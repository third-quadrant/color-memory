import { CHANNELS, MODES, type Channel, type Hsl, type ModeId } from "./color-game.ts";

export type ItemId = "outline" | "afterimage" | "study" | "sample" | "blank" | "vanishing" | "overpaint" | "gilding" | "exposure";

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
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const MAX_ITEMS = 3;
export const ITEM_SCORE = 80;
export const CHOICE_SCORE = 95;
export const PITY_POINTS = 200;
export const itemRule = (mode: ModeId) => mode === "full" ? `${ITEM_SCORE}점 이상이거나 ${PITY_POINTS}점이 쌓이면 아이템을 얻어요` : `${ITEM_SCORE}점 이상이면 아이템을 얻어요`;
export const AFTERIMAGE_MS = 700;

/** With a single value to find, being told that value would be a free 100. */
export const itemInMode = (id: ItemId, mode: ModeId) => id !== "sample" || mode === "full";
export const offerSize = (shown: number) => shown >= CHOICE_SCORE ? 2 : shown >= ITEM_SCORE ? 1 : 0;

/** Two different items. A round that earned only one uses the first. */
export function rollItems(mode: ModeId, random: () => number = Math.random): ItemId[] {
  const pool = ITEM_IDS.filter(id => itemInMode(id, mode));
  return [0, 1].map(() => {
    let left = random() * pool.reduce((total, id) => total + ITEMS[id].weight, 0);
    const index = pool.findIndex(id => (left -= ITEMS[id].weight) < 0);
    return pool.splice(index, 1)[0]!;
  });
}

export type Direction = -1 | 0 | 1;
export type ItemEffect = { id: ItemId } & (
  | { id: "outline"; channel: Channel; from: number; to: number }
  | { id: "sample"; channel: Channel; value: number }
  | { id: "vanishing"; from: Hsl; directions: Partial<Record<Channel, Direction>> }
  | { id: "study"; accuracy: number }
  | { id: "afterimage" | "blank" | "overpaint" | "gilding" | "exposure" });

const RANGE_SHARE = .2;

/** What an item reveals. `rolls` are two random numbers in [0, 1). */
export function itemEffect(id: ItemId, { mode, target, guess, accuracy, rolls }: { mode: ModeId; target: Hsl; guess: Hsl; accuracy: number; rolls: readonly [number, number] }): ItemEffect {
  const channels: readonly Channel[] = MODES.find(item => item.id === mode)!.channels;
  const channel = channels[Math.floor(rolls[0] * channels.length)]!;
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
        const difference = target[item] - guess[item];
        const shorter = item === "h" && Math.abs(difference) > 180 ? -difference : difference;
        return [item, Math.sign(shorter)];
      })) };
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
