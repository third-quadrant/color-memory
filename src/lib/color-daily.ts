import { MAX_TOTAL, ROUND_COUNT, makeTarget, type Hsl } from "./color-game.ts";

export type Daily = { day: string };
const version = "1";
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const displayFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "long" });
export const dailyDay = (now = new Date()) => dayFormat.format(now);
export const formatDailyDay = (day: string) => displayFormat.format(new Date(`${day}T00:00:00+09:00`));
export const scoreHundredths = (points: number) => Math.round(points * 100);
const validScore = (value: number) => Number.isInteger(value) && value >= 0 && value <= MAX_TOTAL * 100;

export function parseDaily(search: string): Daily | undefined {
  const values = new URLSearchParams(search);
  const day = values.get("day");
  if (values.get("daily") !== version || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day || date.getUTCFullYear() < 1) return;
  return { day };
}

export function dailyLink(address: string, day: string) {
  const url = new URL(address);
  url.search = "";
  url.hash = "";
  url.searchParams.set("daily", version);
  url.searchParams.set("day", day);
  return url.href;
}

// The v1 sequence is fixed so that old invitations keep the same colors.
export function dailyPalette(day: string): Hsl[] {
  let seed = Number(day.replaceAll("-", ""));
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let bits = Math.imul(seed ^ (seed >>> 15), seed | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
  const palette: Hsl[] = [];
  for (let index = 0; index < ROUND_COUNT; index++) palette.push(makeTarget("full", palette[index - 1], random));
  return palette;
}

const recordKey = (day: string) => `color-memory.daily.v${version}.${day}`;
export function readDailyBest(day: string) {
  try {
    const raw = localStorage.getItem(recordKey(day));
    const score = raw !== null && /^\d{1,5}$/.test(raw) ? Number(raw) : NaN;
    if (validScore(score)) return score;
  } catch { /* Play still works without browser storage. */ }
}

export function saveDailyBest(day: string, score: number) {
  try {
    if (validScore(score) && score > (readDailyBest(day) ?? -1)) localStorage.setItem(recordKey(day), String(score));
  } catch { /* Play still works without browser storage. */ }
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
const daysKey = `color-memory.daily.days.v${version}`;
const dayBefore = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00Z`) - count * DAY).toISOString().slice(0, 10);
/** A game begun just before midnight still counts for the day it was dealt. */
export const playedOnTime = (day: string, now = Date.now()) => day === dailyDay(new Date(now)) || day === dailyDay(new Date(now - HOUR));

/** Days finished on the day itself. Before the first save, days with a best score stand in for them. */
export function readDailyDays(): string[] {
  try {
    const raw = localStorage.getItem(daysKey), prefix = recordKey("");
    const days: unknown = raw !== null ? JSON.parse(raw)
      : Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "").filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
    if (Array.isArray(days)) return days.filter((day): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day));
  } catch { /* Play still works without browser storage. */ }
  return [];
}

/** Call before saveDailyBest, so that an old invitation finished late never counts as a day played. */
export function saveDailyDay(day: string, now = Date.now()) {
  const days = readDailyDays();
  try {
    localStorage.setItem(daysKey, JSON.stringify(playedOnTime(day, now) && !days.includes(day) ? [...days, day] : days));
  } catch { /* Play still works without browser storage. */ }
}

/** Consecutive days up to today, or up to yesterday while today is still open. */
export function dailyStreak(days: string[], today: string) {
  const played = new Set(days), done = played.has(today);
  let count = 0;
  while (played.has(dayBefore(today, count + (done ? 0 : 1)))) count++;
  const week = Array.from({ length: 7 }, (_, index) => dayBefore(today, 6 - index)).map(day => ({ day, played: played.has(day) }));
  return { count, done, week };
}
