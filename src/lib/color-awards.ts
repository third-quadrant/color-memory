import { MODES, ROUND_COUNT, type Hsl, type ModeId } from "./color-game.ts";
import { playedOnTime, dailyPalette } from "./color-daily.ts";
import { ITEMS, ITEM_IDS, type ItemId } from "./color-items.ts";
import type { Variant } from "./color-illusion.ts";
import { checkRun, parseMoves, type Move } from "./color-ranking.ts";
import { roundPoints, scoringBar, shownAccuracy, survivalRounds, survivalScore, type SurvivalRound } from "./color-survival.ts";
import { evaluateColor } from "./perceptual-color.ts";

/** `hits` counts the hindrances a round was played under. */
export type AwardMove = Move & { hits?: number };
export type AwardGame = { id: string; at: number; kind: "rounds" | "survival" | "daily" | "room"; mode: ModeId; variant: Variant; items?: boolean; day?: string; comeback?: boolean; moves: AwardMove[] };

// Named after pigments. `from` is included and `to` is not.
export const HUES = [
  { id: "vermilion", color: "빨강", name: "버밀리언", from: 345, to: 15, tints: ["#ff5a43", "#b81f2d"] },
  { id: "ochre", color: "주황", name: "오커", from: 15, to: 45, tints: ["#f29a3c", "#a8541a"] },
  { id: "cadmium", color: "노랑", name: "카드뮴", from: 45, to: 75, tints: ["#ffdf3d", "#c99a10"] },
  { id: "viridian", color: "초록", name: "비리디언", from: 75, to: 165, tints: ["#35c48d", "#0e6b52"] },
  { id: "cerulean", color: "파랑", name: "세룰리안", from: 165, to: 225, tints: ["#4cc3ee", "#1878ad"] },
  { id: "ultramarine", color: "남색", name: "울트라마린", from: 225, to: 265, tints: ["#5468f5", "#221f9c"] },
  { id: "violet", color: "보라", name: "바이올렛", from: 265, to: 345, tints: ["#c367e8", "#7a2697"] },
] as const;
export type HueId = (typeof HUES)[number]["id"];
export const hueOf = (h: number) => HUES.find(({ from, to }) => from > to ? h >= from || h < to : h >= from && h < to)!.id;

export const HUE_TIERS = [
  { name: "초벌", average: 80, count: 10 },
  { name: "채색", average: 85, count: 15 },
  { name: "광택", average: 90, count: 20 },
  { name: "걸작", average: 93, count: 20 },
] as const;
const RECENT = 20;
const GLOSS = 2;

/** These turn up rarely or count only when they work, so fewer are asked for. */
const RARE: readonly ItemId[] = ["signature", "blank", "overpaint"];
export const itemGoals = (id: ItemId) => RARE.includes(id) ? [3, 10, 25] : [10, 30, 80];
export const ITEM_AVERAGE = 85;
const itemDeed: Partial<Record<ItemId, string>> = { signature: "서명을 성공하기", overpaint: "덧칠로 탈락 막기" };

export const SPECIALS = [
  { id: "primary", name: "원색", goal: 1, condition: "정확도 100을 한 번 달성하기" },
  { id: "series", name: "연작", goal: 3, condition: "한 게임에서 세 라운드 연속 95 이상 받기" },
  { id: "bare", name: "맨눈", goal: 10, condition: "아이템 없는 서바이벌에서 10라운드 통과하기" },
  { id: "opus", name: "대작", goal: 1000, condition: "한 라운드에 1,000점 이상 얻기" },
  { id: "hair", name: "한 끗", goal: 1, condition: "서바이벌에서 60점 이상인 컷과 똑같은 정확도로 통과하기" },
  { id: "spectrum", name: "스펙트럼", goal: 5, condition: "서바이벌 한 판에서 일곱 색 중 다섯 색을 85 이상으로 맞추기" },
  { id: "illusion", name: "착시 해부", goal: 20, condition: "착시 모드에서 90 이상을 20번 받기" },
  { id: "week", name: "일주일의 색", goal: 7, condition: "오늘의 5색을 7일 연속 그날 끝내기" },
  { id: "comeback", name: "역전", goal: 1, condition: "사람이 두 명 이상인 방에서 4라운드까지 꼴찌였다가 우승하기" },
  { id: "scatter", name: "난반사", goal: 1, condition: "방해를 2개 받은 라운드에서 90 이상 받기" },
  { id: "rainbow", name: "무지개", goal: 7, condition: "일곱 색 모두 ‘광택’ 달성하기" },
  { id: "edition", name: "판본", goal: 1, hidden: true, condition: "한 게임에서 세 라운드 연속 똑같은 정확도 받기" },
  { id: "negative", name: "네거티브", goal: 1, hidden: true, condition: "풀컬러에서 목표색의 정반대 색조 고르기" },
] as const satisfies readonly { id: string; name: string; goal: number; condition: string; hidden?: true }[];
export type SpecialId = (typeof SPECIALS)[number]["id"];

export type Tally = { count: number; recent: number[] };
export type Progress = {
  hues: Partial<Record<HueId, Tally>>; items: Partial<Record<ItemId, Tally>>;
  /** How close each special award has come, in the unit of its goal. */
  best: Partial<Record<SpecialId, number>>;
  days: string[];
  /** Award id to the time it was won. Once won, it stays. */
  awards: Record<string, number>;
};
export const emptyProgress = (): Progress => ({ hues: {}, items: {}, best: {}, days: [], awards: {} });

export type AwardTier = { award: string; label: string; condition: string; count: number; average?: number };
export type AwardFamily = { id: string; name: string; hidden?: boolean; tiers: AwardTier[] } & (
  | { kind: "hue"; hue: (typeof HUES)[number] } | { kind: "item"; item: ItemId } | { kind: "special"; special: SpecialId });

export const FAMILIES: readonly AwardFamily[] = [
  ...HUES.map((hue): AwardFamily => ({ id: `hue:${hue.id}`, kind: "hue", hue, name: hue.name, tiers: HUE_TIERS.map((tier, index) => ({
    award: `hue:${hue.id}:${index + 1}`, label: tier.name, count: tier.count, average: tier.average, condition: `최근 ${hue.color} ${tier.count}번의 평균 ${tier.average} 이상`,
  })) })),
  ...ITEM_IDS.map((item): AwardFamily => ({ id: `item:${item}`, kind: "item", item, name: ITEMS[item].name, tiers: itemGoals(item).map((count, index) => {
    const average = index === 2 && !RARE.includes(item) ? ITEM_AVERAGE : undefined;
    return { award: `item:${item}:${index + 1}`, label: `${index + 1}단계`, count, average, condition: `${itemDeed[item] ?? `${ITEMS[item].name} 쓰기`} ${count}번${average ? `, 최근 쓴 ${RECENT}라운드의 평균 ${average} 이상` : ""}` };
  }) })),
  ...SPECIALS.map((special): AwardFamily => ({ id: `special:${special.id}`, kind: "special", special: special.id, name: special.name, hidden: "hidden" in special, tiers: [{ award: `special:${special.id}`, label: "특별", count: special.goal, condition: special.condition }] })),
];
export const AWARD_COUNT = FAMILIES.reduce((total, family) => total + family.tiers.length, 0);
export function findAward(award: string) {
  for (const family of FAMILIES) {
    const tier = family.tiers.findIndex(item => item.award === award);
    if (tier >= 0) return { family, tier };
  }
}
export const wonTiers = (family: AwardFamily, { awards }: Progress) => family.tiers.filter(tier => tier.award in awards).length;

const mean = (values: readonly number[]) => values.reduce((total, value) => total + value, 0) / values.length;
/** Where a tier stands now. The average looks only at as many rounds as the tier asks for. */
export function tierStanding(family: AwardFamily, tier: AwardTier, progress: Progress) {
  const tally = family.kind === "hue" ? progress.hues[family.hue.id] : family.kind === "item" ? progress.items[family.item] : undefined;
  const count = family.kind === "special" ? progress.best[family.special] ?? 0 : tally?.count ?? 0;
  const recent = tier.average === undefined || !tally ? [] : tally.recent.slice(-Math.min(RECENT, tier.count));
  return { count, average: recent.length ? mean(recent) : undefined, met: count >= tier.count && (tier.average === undefined || (recent.length > 0 && mean(recent) >= tier.average)) };
}

/** The daily challenge can be replayed with its answers known, so only the first try of each day counts. */
export const gameKey = (game: Pick<AwardGame, "id" | "day">) => game.day ? `daily:${game.day}` : game.id;

/** Reads a finished game as it was sent. Undefined when it could not have been played. */
export function parseGame(value: unknown, now = Date.now()): AwardGame | undefined {
  const { id, at, kind, mode: sentMode, variant, items, day, comeback, moves } = (value ?? {}) as Record<string, unknown>;
  const mode = MODES.find(item => item.id === sentMode)?.id;
  if (typeof id !== "string" || !/^[\w:-]{8,64}$/.test(id) || !mode || (variant !== "standard" && variant !== "illusion") || !Array.isArray(moves)) return;
  const base = { id, at: typeof at === "number" && at > 0 && at <= now ? at : now, mode, variant } as const;
  if (kind === "survival") {
    const run = checkRun(mode, moves, items === true);
    return run && { ...base, kind, items: items === true, moves: run.moves };
  }
  const parsed = parseMoves(mode, moves, kind === "room");
  if (!parsed) return;
  if (kind === "daily") {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || mode !== "full" || variant !== "standard" || parsed.length !== ROUND_COUNT) return;
    const palette = dailyPalette(day);
    return parsed.every(({ target }, index) => (["h", "s", "l"] as const).every(channel => target[channel] === palette[index]![channel])) ? { ...base, kind, day, moves: parsed } : undefined;
  }
  if (kind === "rounds") return parsed.length === ROUND_COUNT ? { ...base, kind, moves: parsed } : undefined;
  if (kind !== "room" || parsed.length > ROUND_COUNT || parsed.some(({ items }) => items?.some(item => item === "blank" || item === "overpaint"))) return;
  return { ...base, kind, comeback: comeback === true && parsed.length === ROUND_COUNT, moves: parsed.map((move, index) => ({ ...move, hits: (moves[index] as AwardMove).hits === 2 ? 2 : 0 })) };
}

const longest = <T,>(values: readonly T[], holds: (value: T, before: T | undefined) => boolean) => {
  let run = 0, most = 0;
  values.forEach((value, index) => { run = holds(value, values[index - 1]) ? run + 1 : 0; most = Math.max(most, run); });
  return most;
};
const DAY = 86_400_000;
const streakEnding = (days: readonly string[], last: string) => {
  let count = 0;
  while (days.includes(new Date(Date.parse(last) - count * DAY).toISOString().slice(0, 10))) count++;
  return count;
};
const oppositeHue = (a: Hsl, b: Hsl) => Math.abs(Math.abs(a.h - b.h) - 180) <= 10;

/** Adds one finished game, checking every award after every round. */
export function applyGame(before: Progress, game: AwardGame): Progress {
  const next = structuredClone(before);
  const reach = (id: SpecialId, value: number) => { next.best[id] = Math.max(next.best[id] ?? 0, value); };
  const tally = (list: Partial<Record<string, Tally>>, id: string, times: number, shown?: number) => {
    const old = list[id] ?? { count: 0, recent: [] };
    list[id] = { count: old.count + times, recent: shown === undefined ? old.recent : [...old.recent, shown].slice(-RECENT) };
  };
  const settle = () => {
    for (const family of FAMILIES) family.tiers.forEach((tier, index) => {
      if (tier.award in next.awards || !tierStanding(family, tier, next).met) return;
      // A higher tier brings the ones below it along.
      for (const { award } of family.tiers.slice(0, index + 1)) next.awards[award] ??= game.at;
    });
  };

  const results = game.moves.map(({ target, guess, items }) => ({ ...evaluateColor(game.mode, target, guess), items }));
  const rounds: readonly (SurvivalRound | undefined)[] = game.kind === "survival" ? survivalRounds(results) : [];
  const played = game.moves.map((_, index) => results[index]!.items?.includes("blank") ? undefined : shownAccuracy(results[index]!));
  const found = new Set<HueId>();
  game.moves.forEach(({ target, guess, items = [], hits }, index) => {
    const shown = played[index], round = rounds[index], result = results[index]!;
    const deeds = new Map<ItemId, number>();
    for (const item of items) {
      const worked = item === "signature" ? shown !== undefined && shown >= (round ? scoringBar(round, items) : 90)
        : item === "overpaint" ? shown !== undefined && !!round && shown < round.threshold : true;
      if (worked) deeds.set(item, (deeds.get(item) ?? 0) + 1);
    }
    for (const [item, times] of deeds) tally(next.items, item, times, RARE.includes(item) ? undefined : shown);
    if (shown !== undefined) {
      const hue = hueOf(target.h);
      tally(next.hues, hue, 1, shown);
      if (shown === 100) reach("primary", 1);
      if (game.variant === "illusion" && shown >= 90) next.best.illusion = (next.best.illusion ?? 0) + 1;
      if (hits === 2 && shown >= 90) reach("scatter", 1);
      if (game.mode === "full" && oppositeHue(target, guess)) reach("negative", 1);
      if (round) {
        reach("opus", roundPoints(result, round));
        if (round.threshold >= 60 && shown === round.threshold) reach("hair", 1);
        if (shown >= 85) found.add(hue);
      }
    }
    settle();
  });
  reach("series", longest(played, shown => shown !== undefined && shown >= 95));
  if (longest(played, (shown, last) => shown !== undefined && shown === last) >= 2) reach("edition", 1);
  if (game.kind === "survival") {
    reach("spectrum", found.size);
    if (!game.items) reach("bare", survivalScore(results).rounds);
  }
  if (game.comeback) reach("comeback", 1);
  if (game.day && playedOnTime(game.day, game.at) && !next.days.includes(game.day)) {
    // Eight days are plenty to tell a week in a row.
    next.days = [...next.days, game.day].sort().slice(-8);
    next.best.week = streakEnding(next.days, next.days.at(-1)!);
  }
  settle();
  next.best.rainbow = HUES.filter(hue => `hue:${hue.id}:${GLOSS + 1}` in next.awards).length;
  settle();
  return next;
}
export const gainedAwards = (before: Progress, after: Progress) => FAMILIES.flatMap(family => family.tiers.map(tier => tier.award)).filter(award => award in after.awards && !(award in before.awards));

export type Member = { login: string; nickname: string | null; /** Signed up in this browser, so its nickname belongs to the account. */ linked: boolean; progress: Progress };
export const cleanLogin = (value: unknown) => {
  const login = typeof value === "string" ? value.trim().toLowerCase() : "";
  return /^[a-z][a-z0-9_]{3,19}$/.test(login) ? login : undefined;
};
export const LOGIN_RULE = "아이디는 영문으로 시작하는 4~20자의 영문, 숫자, 밑줄(_)이에요";
/** What is wrong with a new password, if anything. */
export function passwordProblem(password: unknown, login: string) {
  if (typeof password !== "string" || password.length < 8) return "비밀번호는 8자 이상으로 정해 주세요";
  if (password.length > 100) return "비밀번호는 100자까지 쓸 수 있어요";
  const plain = password.toLowerCase();
  if (plain.includes(login) || new Set(plain).size < 4 || /^(?:password|qwer|asdf|1q2w|1234|abcd|0123|9876)/.test(plain)) return "쉽게 짐작할 수 있는 비밀번호예요. 다른 것으로 정해 주세요";
}
export const cleanRecoveryCode = (value: unknown) => typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
