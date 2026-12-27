import { MODES, ROUND_COUNT, exposureMs, type Hsl, type ModeId } from "./color-game.ts";
import { ITEMS, ITEM_IDS, itemBoost, itemInMode, offerSize, signatureMissed, type ItemId } from "./color-items.ts";
import type { BotLevel } from "./color-bot.ts";
import type { Variant } from "./color-illusion.ts";

export type AttackId = "aperture" | "pointillism" | "complement" | "print" | "croquis" | "fresco";
export type GuardId = "varnish";
export type HandId = ItemId | AttackId | GuardId;

export const ATTACKS: Record<AttackId, { name: string; description: string }> = {
  aperture: { name: "조리개", description: "색을 보는 시간이 절반이 돼요" },
  pointillism: { name: "점묘", description: "목표색이 점으로 흩어져 보여요" },
  complement: { name: "보색", description: "맞추는 색이 보색에 둘러싸여요" },
  print: { name: "판화", description: "막대가 뒤집히고 색 띠가 사라져요" },
  croquis: { name: "크로키", description: "8초 안에 맞춰야 해요" },
  fresco: { name: "프레스코", description: "막대마다 세 번만 움직일 수 있어요" },
};
export const ATTACK_IDS = Object.keys(ATTACKS) as AttackId[];
export const isAttack = (id: string): id is AttackId => id in ATTACKS;
/** Items spent while matching the color. Hindrances and varnish are spent on the results screen instead. */
export const isHelper = (id: string): id is ItemId => id in ITEMS;
export const VARNISH = { name: "바니시", description: "다음 라운드에 처음 받는 방해를 막아요" };
export const FRESCO_MOVES = 3;
const ROOM_GILDING = 1.5;
/** Rooms have no bar to clear, so gilding carries no risk there and pays less than in survival. */
export const roomBoost = (items: readonly ItemId[]) => items.includes("gilding") && !items.includes("signature") ? ROOM_GILDING : itemBoost(items);
export const roomPoints = (shown: number, items: readonly ItemId[]) => signatureMissed(shown, items) ? 0 : Math.round(shown * roomBoost(items));

// Skipping a round or surviving one means nothing where nobody drops out.
const helpers = (mode: ModeId): HandId[] => [...ITEM_IDS.filter(id => id !== "blank" && id !== "overpaint" && itemInMode(id, mode)), "varnish"];
export const handItem = (id: HandId) => isAttack(id) ? ATTACKS[id] : id === "varnish" ? VARNISH : id === "gilding" ? { name: ITEMS.gilding.name, description: `이번 점수가 ${ROOM_GILDING}배예요` } : ITEMS[id];

export const MAX_PLAYERS = 8;
export const MAX_ATTACKS = 2;
export const COUNTDOWN_MS = 4000;
export const REPRODUCE_MS = 30_000;
export const CROQUIS_MS = 8000;
export const REVEAL_MS = 30_000;
/** How late a color may still arrive after the player's own deadline. */
export const GRACE_MS = 3000;

export function rollHand(mode: ModeId, count: number, random: () => number = Math.random): HandId[] {
  const own = helpers(mode);
  const rolled: HandId[] = [];
  while (rolled.length < count) {
    const pool = (random() < .5 ? own : ATTACK_IDS).filter(id => !rolled.includes(id));
    rolled.push(pool[Math.floor(random() * pool.length)]!);
  }
  return rolled;
}

export const ROOM_PAIR_SCORE = 95;
/** How many are on offer, of which one is kept: 80 or more shows one, 95 or more two, and the lowest score of the round always sees one. */
export function earnedCounts(scores: readonly (number | undefined)[]) {
  const played = scores.filter(score => score !== undefined);
  const lowest = played.length > 1 ? Math.min(...played) : -1;
  return scores.map(score => score === undefined ? 0 : Math.max(offerSize(score, ROOM_PAIR_SCORE), score === lowest ? 1 : 0));
}

export const roomExposure = (round: number, exposed: boolean, attacks: readonly AttackId[]) =>
  exposureMs(round) * (exposed ? 2 : 1) * (attacks.includes("aperture") ? .5 : 1);
export const roomDeadline = (startsAt: number, exposure: number, attacks: readonly AttackId[]) =>
  startsAt + exposure + (attacks.includes("croquis") ? CROQUIS_MS : REPRODUCE_MS);

export type RoomSettings = { mode: ModeId; variant: Variant; items: boolean };
export type RoomPlayer = { seat: number; name: string; present: boolean; submitted: boolean; ready: boolean; hand: number; bot?: BotLevel };
export type RoomGuess = { seat: number; guess: Hsl; items: ItemId[]; shown: number; points: number };
export type RoomRound = { target: Hsl; guesses: RoomGuess[] };
export type RoomAttack = { round: number; from: number; to: number; item: AttackId; blocked?: boolean };
export type RoomState = RoomSettings & {
  code: string; now: number; status: "lobby" | "playing" | "over"; game: number; round: number;
  startsAt: number; revealed: boolean; nextAt: number;
  /** The color of the round being played. Earlier ones are in `rounds`. */
  target?: Hsl;
  host: number; players: RoomPlayer[]; rounds: RoomRound[]; attacks: RoomAttack[];
  /** Who put on varnish, and for which round. */
  guards: { round: number; seat: number }[];
  me?: { seat: number; hand: HandId[]; /** Two on offer after a strong round. The first is already in hand and can be swapped for the second. */ pair?: HandId[]; used: ItemId[]; guess?: Hsl; exposure: number; deadline: number };
};

export function parseSettings(value: unknown): RoomSettings | undefined {
  const { mode, variant, items } = (value ?? {}) as Record<string, unknown>;
  const known = MODES.find(item => item.id === mode)?.id;
  if (known && (variant === "standard" || variant === "illusion") && typeof items === "boolean") return { mode: known, variant, items };
}

export const LAST_ROUND = ROUND_COUNT;

/** Highest total first; equal totals share a rank. */
export function standings(players: readonly { seat: number; name: string }[], rounds: readonly RoomRound[]) {
  const rows = players.map(({ seat, name }) => ({ seat, name, points: rounds.reduce((total, round) => total + (round.guesses.find(guess => guess.seat === seat)?.points ?? 0), 0) }))
    .sort((a, b) => b.points - a.points || a.seat - b.seat);
  return rows.map(row => ({ ...row, rank: 1 + rows.filter(other => other.points > row.points).length }));
}

export const parseRoomCode = (value: string) => {
  const code = value.trim().toUpperCase();
  return /^[A-Z2-9]{5}$/.test(code) ? code : undefined;
};
