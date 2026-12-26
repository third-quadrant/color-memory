import { CHANNELS, MODES, type Channel, type Hsl, type ModeId } from "./color-game.ts";

export type ItemId = "outline" | "afterimage" | "study" | "sample" | "blank" | "vanishing" | "overpaint" | "gilding" | "exposure" | "diptych" | "critique" | "signature";

export const SIGNATURE_SCORE = 90;

// Weight is how often an item turns up. The two that rescue a round are rarer.
export const ITEMS: Record<ItemId, { name: string; description: string; weight: number }> = {
  outline: { name: "윤곽", description: "수치 하나의 대략적인 범위를 봐요", weight: 3 },
  afterimage: { name: "잔상", description: "목표색을 잠깐 다시 봐요", weight: 3 },
  study: { name: "습작", description: "지금 색의 정확도를 미리 봐요", weight: 3 },
  sample: { name: "표본", description: "수치 하나의 정답을 알아내요", weight: 3 },
  blank: { name: "여백", description: "이번 라운드를 점수 없이 건너뛰어요", weight: 1 },
  vanishing: { name: "소실점", description: "수치를 옮길 방향을 봐요", weight: 3 },
  overpaint: { name: "덧칠", description: "기준에 못 미쳐도 한 번 버텨요", weight: 1 },
  gilding: { name: "금박", description: "통과하면 이번 점수가 2배예요", weight: 3 },
  exposure: { name: "노출", description: "다음 색을 두 배 오래 봐요", weight: 3 },
  diptych: { name: "두폭", description: "색을 두 개 만들어 더 가까운 쪽으로 채점해요", weight: 2 },
  critique: { name: "비평", description: "수치마다 조언을 들어요. 가끔 틀려요", weight: 3 },
  signature: { name: "서명", description: `${SIGNATURE_SCORE}점 이상이면 점수가 3배, 아니면 0점이에요. 다른 아이템과 함께 못 써요`, weight: 3 },
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const START_SLOTS = 3;
export const MAX_SLOTS = 6;
/** Survival opens one more slot for every round behind the player. */
export const itemSlots = (rounds: number) => Math.min(MAX_SLOTS, START_SLOTS + rounds);
export const ITEM_SCORE = 80;
export const PAIR_SCORE = 90;
export const PITY_POINTS = 200;
export const itemRule = (mode: ModeId) => mode === "full" ? `${ITEM_SCORE}점 이상이거나 ${PITY_POINTS}점이 쌓이면 아이템 1개, ${PAIR_SCORE}점 이상이면 2개를 얻어요` : `${ITEM_SCORE}점 이상이면 아이템 1개, ${PAIR_SCORE}점 이상이면 2개를 얻어요`;
export const AFTERIMAGE_MS = 700;

/** With a single value to find, being told that value would be a free 100. */
export const itemInMode = (id: ItemId, mode: ModeId) => id !== "sample" || mode === "full";
export const offerSize = (shown: number, pair = PAIR_SCORE) => shown >= pair ? 2 : shown >= ITEM_SCORE ? 1 : 0;

/** Two different items. A round that earned only one uses the first. */
export function rollItems(mode: ModeId, random: () => number = Math.random): ItemId[] {
  const pool = ITEM_IDS.filter(id => itemInMode(id, mode));
  return [0, 1].map(() => {
    let left = random() * pool.reduce((total, id) => total + ITEMS[id].weight, 0);
    const index = pool.findIndex(id => (left -= ITEMS[id].weight) < 0);
    return pool.splice(index, 1)[0]!;
  });
}

/** Which way along the slider and how far: 0 is right, 3 is a long way. */
export type Advice = -3 | -2 | -1 | 0 | 1 | 2 | 3;
export type Direction = -1 | 0 | 1;
export type ItemEffect = { id: ItemId } & (
  | { id: "outline"; channel: Channel; from: number; to: number }
  | { id: "sample"; channel: Channel; value: number }
  | { id: "vanishing"; from: Hsl; directions: Partial<Record<Channel, Direction>> }
  | { id: "critique"; advice: Partial<Record<Channel, Advice>> }
  | { id: "study"; accuracy: number }
  | { id: "afterimage" | "blank" | "overpaint" | "gilding" | "exposure" | "diptych" | "signature" });

// These either work once or not at all, so a second one in the same round would be wasted.
export const oncePerRound = (id: ItemId) => id === "gilding" || id === "exposure" || id === "overpaint" || id === "blank" || id === "diptych" || id === "signature";

/** A signature stands alone: nothing else in the same round, before it or after. */
export const signatureClash = (id: ItemId, used: readonly ItemId[]) => used.length > 0 && (id === "signature" || used.includes("signature"));
export const itemBoost = (items: readonly ItemId[] = []) => items.includes("signature") ? 3 : items.includes("gilding") ? 2 : 1;
export const signatureMissed = (shown: number, items: readonly ItemId[] = []) => items.includes("signature") && shown < SIGNATURE_SCORE;

const openChannels = (id: ItemId, mode: ModeId, used: readonly ItemEffect[]) => MODES.find(item => item.id === mode)!.channels
  .filter(channel => !used.some(effect => (effect.id === "sample" || effect.id === id) && "channel" in effect && effect.channel === channel));

/** Several items work together in one round, as long as each still has something to add. */
export const canUseItem = (id: ItemId, mode: ModeId, used: readonly ItemEffect[]) => signatureClash(id, used.map(effect => effect.id)) ? false : oncePerRound(id) ? !used.some(effect => effect.id === id)
  : id === "outline" || id === "sample" ? openChannels(id, mode, used).length > 0 : true;

const RANGE_SHARE = .2;
const WRONG_ADVICE = .2;

// The slider has two ends, so hue points along it rather than around the wheel.
const wayTo = (channel: Channel, target: Hsl, guess: Hsl) => target[channel] - guess[channel];

function advise(channel: Channel, target: Hsl, guess: Hsl, wrong: number, side: number): Advice {
  const { max } = CHANNELS[channel];
  const way = wayTo(channel, target, guess), size = Math.abs(way);
  const share = size / max;
  const near = share <= .03 || (channel === "h" && 360 - size <= max * .03);
  const right = near ? 0 : Math.sign(way) * (share <= .1 ? 1 : share <= .25 ? 2 : 3);
  if (wrong >= WRONG_ADVICE) return right as Advice;
  // Off by one step only, so bad advice never sends anybody the opposite way.
  return (Math.abs(right) === 3 ? right - Math.sign(right) : right + (side < .5 ? -1 : 1)) as Advice;
}

/** What an item reveals. `rolls` are two random numbers in [0, 1). */
export function itemEffect(id: ItemId, { mode, target, guess, accuracy, rolls, used = [] }: { mode: ModeId; target: Hsl; guess: Hsl; accuracy: number; rolls: readonly [number, number]; used?: readonly ItemEffect[] }): ItemEffect {
  const channels: readonly Channel[] = MODES.find(item => item.id === mode)!.channels;
  const open = openChannels(id, mode, used);
  const pool = open.length ? open : channels;
  const channel = pool[Math.floor(rolls[0] * pool.length)]!;
  const { max } = CHANNELS[channel];
  switch (id) {
    case "outline": {
      const width = Math.round(max * RANGE_SHARE);
      // The answer can sit anywhere inside, so the middle is no better a guess than the edge.
      const from = Math.min(max - width, Math.max(0, target[channel] - Math.floor(rolls[1] * (width + 1))));
      return { id, channel, from, to: from + width };
    }
    case "sample":
      return { id, channel, value: target[channel] };
    case "vanishing":
      return { id, from: guess, directions: Object.fromEntries(channels.map(item => {
        return [item, Math.sign(wayTo(item, target, guess))];
      })) };
    case "critique":
      return { id, advice: Object.fromEntries(channels.map((item, index) => [item, advise(item, target, guess, (rolls[0] + index * .618) % 1, (rolls[1] + index * .618) % 1)])) };
    case "study":
      return { id, accuracy };
    default:
      return { id };
  }
}

const PREFERENCE_KEY = "color-memory.items.v1";
export function readItemsEnabled() {
  try { return localStorage.getItem(PREFERENCE_KEY) === "on"; } catch { return false; }
}
export function saveItemsEnabled(enabled: boolean) {
  try { localStorage.setItem(PREFERENCE_KEY, enabled ? "on" : "off"); } catch { /* Still works for this visit. */ }
}
