import { MAX_TOTAL, MODES, ROUND_COUNT, type ModeId } from "./color-game.ts";
import type { Variant } from "./color-illusion.ts";

export type Records = Partial<Record<ModeId, { total: number; completedRounds: number }>>;
export type LegacyRecords = Partial<Record<ModeId, { points: number; round: number }>>;
export const LEGACY_KEY = "color-memory.records.v1";
export const PREVIOUS_RECORD_KEY = "color-memory.records.perceptual.v1";
export const RECORD_KEY = "color-memory.records.perceptual.v2";
const TINTED_RECORD_KEY = "color-memory.records.tinted.v1";
const ILLUSION_RECORD_KEY = "color-memory.records.illusion.v1";

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function read(key: string) {
  try { return object(JSON.parse(localStorage.getItem(key) ?? "null")); }
  catch { return undefined; }
}

export function readLegacyRecords(): LegacyRecords {
  const data = read(LEGACY_KEY);
  const entries: LegacyRecords = {};
  for (const { id } of MODES) {
    const entry = object(data?.[id]);
    const points = entry?.points;
    if (typeof points === "number" && Number.isInteger(points) && points >= 0 && points <= MAX_TOTAL * 10 && entry?.round === ROUND_COUNT) {
      entries[id] = { points, round: ROUND_COUNT };
    }
  }
  return entries;
}

function readPerceptualRecords(key: string, scoring: string): Records {
  const data = read(key);
  const modes = data?.scoring === scoring ? object(data?.modes) : undefined;
  const entries: Records = {};
  for (const { id } of MODES) {
    const entry = object(modes?.[id]);
    const total = entry?.total;
    if (typeof total === "number" && Number.isFinite(total) && total >= 0 && total <= MAX_TOTAL && entry?.completedRounds === ROUND_COUNT) {
      entries[id] = { total, completedRounds: ROUND_COUNT };
    }
  }
  return entries;
}

export const readRecords = () => readPerceptualRecords(RECORD_KEY, "perceptual-v2");
export const readPreviousRecords = () => readPerceptualRecords(PREVIOUS_RECORD_KEY, "perceptual-v1");

function writePerceptualRecords(key: string, scoring: string, records: Records) {
  try {
    const modes = readPerceptualRecords(key, scoring);
    for (const { id } of MODES) {
      const entry = records[id];
      if (entry && entry.total > (modes[id]?.total ?? -1)) modes[id] = entry;
    }
    localStorage.setItem(key, JSON.stringify({ scoring, modes }));
  } catch {
    // If local storage is blocked, the active game and its in-memory records still work.
  }
}

export const writeRecords = (records: Records) => writePerceptualRecords(RECORD_KEY, "perceptual-v2", records);

export function readGameRecords(variant: Variant): Records {
  if (variant === "illusion") return readPerceptualRecords(ILLUSION_RECORD_KEY, "illusion-v1");
  const { full, saturation } = readRecords();
  const { mono } = readPerceptualRecords(TINTED_RECORD_KEY, "tinted-v1");
  return { full, saturation, mono };
}

export function writeGameRecord(variant: Variant, mode: ModeId, total: number) {
  const record = { [mode]: { total, completedRounds: ROUND_COUNT } };
  if (variant === "illusion") writePerceptualRecords(ILLUSION_RECORD_KEY, "illusion-v1", record);
  else if (mode === "mono") writePerceptualRecords(TINTED_RECORD_KEY, "tinted-v1", record);
  else writeRecords(record);
}
