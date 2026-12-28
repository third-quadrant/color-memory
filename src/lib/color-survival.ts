import { MODES, type ModeId } from "./color-game.ts";
import { PITY_POINTS, SIGNATURE_SCORE, itemBoost, offerSize, signatureMissed, type ItemId } from "./color-items.ts";
import type { Variant } from "./color-illusion.ts";

export type SurvivalRecord = { points: number; rounds: number };
export type SurvivalRecords = Record<Variant, Partial<Record<ModeId, SurvivalRecord>>>;
export type SurvivalRound = { level: number; step: number; threshold: number; exposureMs: number };

// v1 stored rounds survived at a fixed pace, which can't be compared with these points.
const RECORD_KEYS = { plain: "color-memory.records.survival.v2", items: "color-memory.records.survival-items.v1" } as const;
const PREFERENCE_KEY = "color-memory.survival.v1";

export const survivalThreshold = (level: number) => Math.min(95, 40 + (level - 1) * 4);
export const survivalExposureMs = (level: number) => Math.max(500, Math.round(4000 * .9 ** (level - 1)));

type Graded = { exact: boolean; accuracy: number; items?: readonly ItemId[] };
export const usedIn = (result: { items?: readonly ItemId[] }, id: ItemId) => !!result.items?.includes(id);
// Judge the whole number on screen, so a displayed 40 always clears a threshold of 40.
export const shownAccuracy = ({ exact, accuracy }: Graded) => exact ? 100 : Math.min(99, Math.round(accuracy));

// The weakest of the last three rounds sets how many levels the next round climbs.
function nextStep(results: readonly Graded[]) {
  // A skipped round says nothing about skill, and never speeds up the round after it.
  const played = results.filter(result => !usedIn(result, "blank"));
  if (played.length < 3 || usedIn(results[results.length - 1]!, "blank")) return 1;
  const weakest = Math.min(...played.slice(-3).map(shownAccuracy));
  return weakest >= 90 ? 4 : weakest >= 80 ? 3 : weakest >= 70 ? 2 : 1;
}

/** Every round played so far, plus the one that follows. */
export function survivalRounds(results: readonly Graded[]): SurvivalRound[] {
  let level = 0;
  return Array.from({ length: results.length + 1 }, (_, index) => {
    const step = nextStep(results.slice(0, index));
    level += step;
    const exposed = index > 0 && usedIn(results[index - 1]!, "exposure") ? 2 : 1;
    return { level, step, threshold: survivalThreshold(level), exposureMs: survivalExposureMs(level) * exposed };
  });
}

const clears = (result: Graded, { threshold }: SurvivalRound) => !usedIn(result, "blank") && shownAccuracy(result) >= threshold;
export const survives = (result: Graded, round: SurvivalRound) => usedIn(result, "blank") || usedIn(result, "overpaint") || clears(result, round);
export const pointMultiplier = ({ step }: SurvivalRound, items: readonly ItemId[] = []) => step * itemBoost(items);
/** What the number on screen has to reach before the round earns anything. */
export const scoringBar = ({ threshold }: SurvivalRound, items: readonly ItemId[] = []) => items.includes("signature") ? Math.max(threshold, SIGNATURE_SCORE) : threshold;
// Multiplying by the levels climbed means skipping ahead never costs points against a slower climb.
export const roundPoints = (result: Graded, round: SurvivalRound) => clears(result, round) && !signatureMissed(shownAccuracy(result), result.items) ? shownAccuracy(result) * pointMultiplier(round, result.items) : 0;

/** Whether an exposure used in the round before doubled the time to look. */
export const isExposed = ({ level, exposureMs }: SurvivalRound) => exposureMs > survivalExposureMs(level);

export type ScoreStep = { kind: "round" | "gilding" | "signature"; factor: number; points: number };
/** Each multiplier in the order it is shown, with the points reached after it. */
export function scoreSteps(result: Graded, round: SurvivalRound): ScoreStep[] {
  if (clears(result, round) && signatureMissed(shownAccuracy(result), result.items)) return [{ kind: "signature", factor: 0, points: 0 }];
  const total = roundPoints(result, round);
  if (!total) return [];
  const boost = itemBoost(result.items);
  const steps: ScoreStep[] = [];
  if (round.step > 1) steps.push({ kind: "round", factor: round.step, points: total / boost });
  if (boost > 1) steps.push({ kind: usedIn(result, "signature") ? "signature" : "gilding", factor: boost, points: total });
  return steps;
}

/** `next` is missing where the run would end. */
export type NextCase = { from: number; to: number; next?: SurvivalRound };
/** What the next round could be for every accuracy this one might still reach, best first. */
export function nextRoundCases(results: readonly Graded[], items: readonly ItemId[]): NextCase[] {
  const now = survivalRounds(results).at(-1)!;
  const cases: NextCase[] = [];
  for (let shown = 100; shown >= 0; shown--) {
    const result = { exact: shown === 100, accuracy: shown, items };
    const next = survives(result, now) ? survivalRounds([...results, result]).at(-1)! : undefined;
    const last = cases.at(-1);
    if (last && last.next?.level === next?.level) last.from = shown;
    else cases.push({ from: shown, to: shown, next });
  }
  return cases;
}

/** How many items each round offers. Full color also pays out once enough points build up without one. */
export function itemOffers(mode: ModeId, results: readonly Graded[]): number[] {
  const rounds = survivalRounds(results);
  let saved = 0;
  return results.map((result, index) => {
    const round = rounds[index]!;
    if (usedIn(result, "blank") || !survives(result, round)) return 0;
    saved += roundPoints(result, round);
    const size = offerSize(shownAccuracy(result)) || (mode === "full" && saved >= PITY_POINTS ? 1 : 0);
    if (size) saved = 0;
    return size;
  });
}

export function survivalScore(results: readonly Graded[]): SurvivalRecord {
  const rounds = survivalRounds(results);
  return {
    points: results.reduce((total, result, index) => total + roundPoints(result, rounds[index]!), 0),
    rounds: results.filter((result, index) => clears(result, rounds[index]!)).length,
  };
}

export function readSurvivalEnabled() {
  try { return localStorage.getItem(PREFERENCE_KEY) === "on"; } catch { return false; }
}
export function saveSurvivalEnabled(enabled: boolean) {
  try { localStorage.setItem(PREFERENCE_KEY, enabled ? "on" : "off"); } catch { /* Still works for this visit. */ }
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function readSurvivalRecords(items = false): SurvivalRecords {
  const records: SurvivalRecords = { standard: {}, illusion: {} };
  try {
    const data = JSON.parse(localStorage.getItem(RECORD_KEYS[items ? "items" : "plain"]) ?? "null");
    for (const variant of ["standard", "illusion"] as const) {
      for (const { id } of MODES) {
        const entry = data?.[variant]?.[id];
        if (isCount(entry?.points) && isCount(entry?.rounds)) records[variant][id] = { points: entry.points, rounds: entry.rounds };
      }
    }
  } catch { /* A blocked or damaged record starts empty. */ }
  return records;
}

export function writeSurvivalRecord(variant: Variant, mode: ModeId, record: SurvivalRecord, items = false) {
  const records = readSurvivalRecords(items);
  if (record.points <= (records[variant][mode]?.points ?? 0)) return;
  records[variant][mode] = record;
  try { localStorage.setItem(RECORD_KEYS[items ? "items" : "plain"], JSON.stringify(records)); } catch { /* The record still counts for this visit. */ }
}
