import { CHANNELS, MODES, type Hsl, type ModeId } from "./color-game.ts";
import { oncePerRound, type ItemId } from "./color-items.ts";
import type { AttackId } from "./color-room.ts";
import { evaluateColor } from "./perceptual-color.ts";

export type BotLevel = "easy" | "normal" | "expert";
/** `mean` and `spread` describe the accuracy a bot reaches on an easy first round. */
export const BOT_LEVELS: Record<BotLevel, { name: string; mean: number; spread: number }> = {
  easy: { name: "초보", mean: 52, spread: 15 },
  normal: { name: "보통", mean: 70, spread: 12 },
  expert: { name: "고수", mean: 87, spread: 8 },
};
export const BOT_LEVEL_IDS = Object.keys(BOT_LEVELS) as BotLevel[];
export const parseBotLevel = (value: unknown) => BOT_LEVEL_IDS.find(id => id === value);
export const BOT_NAMES = ["쪽빛", "치자", "이끼", "노을", "살구", "안개", "모래", "석류", "비취", "먹구름"];

const ATTACK_COST: Record<AttackId, number> = { aperture: 9, pointillism: 6, complement: 7, print: 6, croquis: 9, fresco: 6 };
const ROUND_COST = 1.5;
const EXPOSED_GAIN = 5;
// Every further hint says less than the one before.
const HINT_GAINS = [0, 7, 11, 14];

/** The same seed always gives the same numbers, so two requests at once agree on what a bot does. */
export function seededRandom(seed: string) {
  let state = 2166136261;
  for (const letter of seed) state = Math.imul(state ^ letter.codePointAt(0)!, 16777619);
  return () => {
    state = state + 0x6d2b79f5 | 0;
    let mixed = Math.imul(state ^ state >>> 15, 1 | state);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
}

const isHint = (id: ItemId) => id !== "gilding" && id !== "exposure" && id !== "signature";
export const countHints = (items: readonly ItemId[]) => items.filter(isHint).length;

/** Usually spends everything that helps, now and then saves one for later. */
export function botItems(level: BotLevel, hand: readonly ItemId[], random: () => number): ItemId[] {
  // Signing means giving up every other item this round, so it is a gamble even for a sure hand.
  if (hand.includes("signature") && random() < { easy: .25, normal: .15, expert: .5 }[level]) return ["signature"];
  return hand.filter((id, index) => id !== "signature" && (!oncePerRound(id) || hand.indexOf(id) === index)).filter((_, index) => index === 0 || random() < .8);
}

export type BotTurn = { mode: ModeId; target: Hsl; round: number; attacks: readonly AttackId[]; exposed: boolean; hints: number; illusion: boolean };

/** Decides how well the bot remembers this time, then looks for a color that is off by that much. */
export function botGuess(level: BotLevel, { mode, target, round, attacks, exposed, hints, illusion }: BotTurn, random: () => number): Hsl {
  const { mean, spread } = BOT_LEVELS[level];
  const bell = (random() + random() + random() - 1.5) * 2;
  const wanted = Math.min(100, Math.max(5, mean + bell * spread - (round - 1) * ROUND_COST - (illusion ? 3 : 0)
    - attacks.reduce((cost, id) => cost + ATTACK_COST[id], 0) + (exposed ? EXPOSED_GAIN : 0) + HINT_GAINS[Math.min(hints, 3)]!));
  const channels = MODES.find(item => item.id === mode)!.channels;
  let best = target, bestGap = 100 - wanted;
  for (let attempt = 0; attempt < 40; attempt++) {
    const reach = random() ** 2;
    const guess = { ...target };
    for (const channel of channels) {
      const { max } = CHANNELS[channel];
      const moved = Math.round(target[channel] + (random() * 2 - 1) * reach * max * (channel === "h" ? .5 : 1));
      guess[channel] = channel === "h" ? (moved + 360) % 360 : Math.min(max, Math.max(0, moved));
    }
    const gap = Math.abs(evaluateColor(mode, target, guess).accuracy - wanted);
    if (gap < bestGap) { best = guess; bestGap = gap; }
  }
  return best;
}

/** How long after the target disappears the bot hands in its color. */
export const botThinkMs = (attacks: readonly AttackId[], random: () => number) => attacks.includes("croquis") ? 2500 + random() * 4000 : 5000 + random() * 11_000;
/** Long enough for everybody to have seen the scores count up. */
export const botAttackMs = (random: () => number) => 4000 + random() * 5000;
