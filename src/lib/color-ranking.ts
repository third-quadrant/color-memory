import { dailyDay, dailyPalette, scoreHundredths } from "./color-daily.ts";
import { MODES, ROUND_COUNT, type Hsl, type ModeId } from "./color-game.ts";
import { ITEM_IDS, MAX_SLOTS, itemSlots, itemInMode, oncePerRound, signatureClash, type ItemId } from "./color-items.ts";
import type { Variant } from "./color-illusion.ts";
import { itemOffers, survivalRounds, survivalScore, survives } from "./color-survival.ts";
import { evaluateColor } from "./perceptual-color.ts";

export type Board = { kind: "daily"; day: string } | { kind: "survival"; mode: ModeId; variant: Variant; items?: boolean };
export type Move = { target: Hsl; guess: Hsl; items?: readonly ItemId[] };
export type RankingRow = { rank: number; name: string; points: number; rounds: number; mine: boolean };
export type Ranking = { nickname: string | null; rows: RankingRow[] };
export type Submitted = { nickname: string; rank: number | null; points: number | null; kept: boolean };

export const MAX_MOVES = 300;
const HOUR = 3_600_000;

export const boardId = (board: Board) => board.kind === "daily" ? `daily:${board.day}` : `survival:${board.mode}:${board.variant}${board.items ? ":items" : ""}`;

export function parseBoard(id: string): Board | undefined {
  const [kind, first, second, third, extra] = id.split(":");
  if (extra !== undefined || (third !== undefined && third !== "items")) return;
  if (kind === "daily" && second === undefined && /^\d{4}-\d{2}-\d{2}$/.test(first ?? "")) return { kind, day: first! };
  const mode = MODES.find(item => item.id === first)?.id;
  if (kind === "survival" && mode && (second === "standard" || second === "illusion")) return { kind, mode, variant: second, items: third === "items" };
}

// A game started just before midnight may still be handed in during the next hour.
export const rankableDay = (day: string, now = Date.now()) => day === dailyDay(new Date(now)) || day === dailyDay(new Date(now - HOUR));

/** The nickname as shown, or undefined when it can't be used. */
export function cleanNickname(value: unknown) {
  if (typeof value !== "string") return;
  const name = value.normalize("NFC").trim().replace(/\s+/g, " ");
  const length = [...name].length;
  return length >= 2 && length <= 10 && /^[\p{L}\p{N}](?:[\p{L}\p{N} _-]*[\p{L}\p{N}])?$/u.test(name) ? name : undefined;
}
export const nicknameKey = (name: string) => name.toLowerCase();

export function parseColor(value: unknown): Hsl | undefined {
  const { h, s, l } = (value ?? {}) as Record<string, unknown>;
  const within = (part: unknown, max: number): part is number => typeof part === "number" && Number.isInteger(part) && part >= 0 && part <= max;
  return within(h, 359) && within(s, 100) && within(l, 100) ? { h, s, l } : undefined;
}

/** A game that was already open before several items were allowed sends a single `item`. */
function parseItems(move: { items?: unknown; item?: unknown }): ItemId[] | undefined {
  const sent = move.items ?? (move.item == null ? [] : [move.item]);
  if (!Array.isArray(sent) || sent.length > MAX_SLOTS) return;
  const items = sent.map(value => ITEM_IDS.find(id => id === value));
  if (items.every(item => item !== undefined) && items.every((item, index) => !oncePerRound(item) || items.indexOf(item) === index)
    && items.every((item, index) => !signatureClash(item, items.slice(0, index)))) return items;
}

/** Grade the submitted colors again, so a made-up total is never accepted. */
export function gradeRun(board: Board, moves: unknown): { points: number; rounds: number } | undefined {
  if (!Array.isArray(moves) || !moves.length || moves.length > MAX_MOVES) return;
  const parsed: Move[] = [];
  for (const move of moves) {
    const target = parseColor(move?.target), guess = parseColor(move?.guess);
    if (!target || !guess) return;
    const items = parseItems(move);
    if (!items || (items.length && (board.kind === "daily" || !board.items || !items.every(item => itemInMode(item, board.mode))))) return;
    parsed.push({ target, guess, items });
  }
  if (board.kind === "daily") {
    const palette = dailyPalette(board.day);
    if (parsed.length !== ROUND_COUNT || parsed.some(({ target }, index) => (["h", "s", "l"] as const).some(channel => target[channel] !== palette[index]![channel]))) return;
    const total = parsed.reduce((sum, { target, guess }) => sum + evaluateColor("full", target, guess).points, 0);
    return { points: scoreHundredths(total) / 100, rounds: ROUND_COUNT };
  }
  // The same ranges makeTarget draws from.
  const [minS, maxS, minL, maxL] = board.mode === "mono" ? [35, 75, 12, 88] : [board.mode === "full" ? 25 : 10, 95, 28, 72];
  if (parsed.some(({ target }) => target.s < minS! || target.s > maxS! || target.l < minL! || target.l > maxL!)) return;
  const results = parsed.map(({ target, guess, items }) => ({ ...evaluateColor(board.mode, target, guess), items }));
  const rounds = survivalRounds(results);
  // A finished run clears every round but its last.
  if (results.some((result, index) => survives(result, rounds[index]!) !== (index < results.length - 1))) return;
  // Every item used must have been earned in an earlier round.
  const offers = itemOffers(board.mode, results);
  let held = 0;
  for (const [index, result] of results.entries()) {
    held -= result.items?.length ?? 0;
    if (held < 0) return;
    // Games opened before slots grew had three from the start.
    if (offers[index]) held = Math.min(Math.max(3, itemSlots(index + 1)), held + 1);
  }
  const score = survivalScore(results);
  return score.points > 0 ? score : undefined;
}
