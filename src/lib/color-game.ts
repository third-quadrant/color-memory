export type ModeId = "full" | "mono" | "saturation";
export type Channel = "h" | "s" | "l";
export type Hsl = Record<Channel, number>;

export const MODES = [
  { id: "full", name: "FULL COLOR", description: "색조, 채도, 명도", channels: ["h", "s", "l"] },
  { id: "mono", name: "MONOCHROME", description: "색조·채도는 고정, 명도만 조절", channels: ["l"] },
  { id: "saturation", name: "SATURATION", description: "채도만", channels: ["s"] },
] as const satisfies ReadonlyArray<{ id: ModeId; name: string; description: string; channels: readonly Channel[] }>;

export const CHANNELS = {
  h: { name: "색조", max: 359, unit: "°", errorUnit: "°" },
  s: { name: "채도", max: 100, unit: "%", errorUnit: "%p" },
  l: { name: "명도", max: 100, unit: "%", errorUnit: "%p" },
} as const;

export const TIMING = { startMs: 4000, decrementMs: 600, minimumMs: 1600, exitMs: 240, enterMs: 340, countMs: 3200, scoreHoldMs: 200, settleMs: 800 } as const;
export const ROUND_COUNT = 5;
export const MAX_TOTAL = ROUND_COUNT * 100;
export const exposureMs = (round: number) => Math.max(TIMING.minimumMs, TIMING.startMs - (round - 1) * TIMING.decrementMs);

export function makeTarget(mode: ModeId, previous?: Hsl, random: () => number = Math.random): Hsl {
  const randomInt = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  if (mode === "mono") {
    const l = randomInt(12, 88);
    return {
      h: previous ? (previous.h + randomInt(45, 315)) % 360 : randomInt(0, 359),
      s: randomInt(35, 75),
      l: previous && Math.abs(previous.l - l) < 10 ? 12 + ((l - 12 + 30) % 77) : l,
    };
  }

  return {
    h: previous ? (previous.h + randomInt(45, 315)) % 360 : randomInt(0, 359),
    s: mode === "full" ? randomInt(25, 95) : randomInt(10, 95),
    l: randomInt(28, 72),
  };
}

export function initialGuess(mode: ModeId, target: Hsl): Hsl {
  if (mode === "mono") return { ...target, l: 50 };
  if (mode === "saturation") return { h: target.h, s: 50, l: target.l };
  return { h: 0, s: 50, l: 50 };
}

const colorCss = ({ h, s, l }: Hsl) => `hsl(${h} ${s}% ${l}%)`;

export function channelDifferencePercent(channel: Channel, target: number, guess: number) {
  const difference = guess - target;
  if (channel !== "h") return difference;
  // Use the shorter arc through 0° and keep the sign at exactly half a turn.
  const arc = difference > 180 ? difference - 360 : difference < -180 ? difference + 360 : difference;
  return (arc / 360) * 100;
}

export function sliderTrack(channel: Channel, color: Hsl) {
  if (channel === "h") {
    return `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map(h => colorCss({ h, s: 100, l: 50 })).join(", ")})`;
  }
  const stops = channel === "s" ? [0, 100] : [0, 50, 100];
  return `linear-gradient(90deg, ${stops.map(value => colorCss({ ...color, [channel]: value })).join(", ")})`;
}

export const formatPoints = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 }).format;
export const formatAccuracy = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 }).format;
