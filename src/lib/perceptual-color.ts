import { HSL, Lab, OKLCH, deltaE2000, sRGB, to, type Coords } from "colorjs.io/fn";
import type { Hsl, ModeId } from "./color-game.ts";

// Gamma-encoded sRGB. The same normalized coordinates feed CSS, Lab/OKLCH, and equality.
export type RGB = readonly [number, number, number];
const wrapHue = (h: number) => ((h % 360) + 360) % 360;

export function renderedRgb({ h, s, l }: Hsl): RGB {
  if (l === 0 || l === 100 || s === 0) return [l / 100, l / 100, l / 100];
  const { coords } = to({ space: HSL, coords: [wrapHue(h), s, l] }, sRGB);
  return [Number(coords[0]), Number(coords[1]), Number(coords[2])];
}

export const rgbCss = (rgb: RGB) => `color(srgb ${rgb.join(" ")})`;
export const rgbHex = (rgb: RGB) => `#${rgb.map(channel => Math.round(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
export function swatchCodeInk(rgb: RGB) {
  const linear = (channel: number) => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  const luminance = .2126 * linear(rgb[0]) + .7152 * linear(rgb[1]) + .0722 * linear(rgb[2]);
  // Pick whichever ink has the higher contrast against the actual swatch.
  return (luminance + .05) / .05 >= 1.05 / (luminance + .05) ? "#000" : "#FFF";
}
export const sameRgb = (a: RGB, b: RGB) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
export const toLab = (rgb: RGB) => to({ space: sRGB, coords: [...rgb] }, Lab).coords;
export const deltaE00 = (a: Coords, b: Coords) => deltaE2000({ space: Lab, coords: a }, { space: Lab, coords: b });
export const oklchChroma = (rgb: RGB) => rgb[0] === rgb[1] && rgb[1] === rgb[2] ? 0 : Number(to({ space: sRGB, coords: [...rgb] }, OKLCH).coords[1]);

function inMode(mode: ModeId, target: Hsl, guess: Hsl): [Hsl, Hsl] {
  if (mode === "mono") return [target, { ...target, l: guess.l }];
  if (mode === "saturation") return [target, { ...target, s: guess.s }];
  return [target, guess];
}

export function colorDistance(mode: ModeId, a: RGB, b: RGB) {
  if (sameRgb(a, b)) return 0;
  if (mode === "saturation") return Math.abs(oklchChroma(a) - oklchChroma(b));
  const labA = toLab(a);
  const labB = toLab(b);
  if (mode === "mono") return Math.abs(Number(labA[0]) - Number(labB[0]));
  return deltaE00(labA, labB);
}

// Shared difficulty curve, normalized to the previous 50-point distance per metric.
// The added sublinear term assigns more penalty per unit to small errors.
const DISTANCE_SCALE = { full: 27, mono: 31, saturation: 0.13 } as const;
const BELOW_PERFECT = 100 - 2 ** -46;

export function distanceToAccuracy(mode: ModeId, distance: number, exact: boolean) {
  if (exact) return 100;
  const x = distance / DISTANCE_SCALE[mode];
  return Math.min(BELOW_PERFECT, 100 * 2 ** (-(x ** 1.35 + .8 * x ** .72)));
}

// One accuracy point is one game point; summing this value never uses the rounded label.
export const accuracyToPoints = (accuracy: number) => accuracy;

/** With two colors made, the closer one counts. */
export function closerColor(mode: ModeId, target: Hsl, guess: Hsl, other?: Hsl) {
  const first = evaluateColor(mode, target, guess);
  const second = other && evaluateColor(mode, target, other);
  return second && second.accuracy > first.accuracy ? { best: second, rest: first, color: other } : { best: first, rest: second, color: guess };
}

export function evaluateColor(mode: ModeId, target: Hsl, guess: Hsl) {
  const [modeTarget, modeGuess] = inMode(mode, target, guess);
  const targetRgb = renderedRgb(modeTarget);
  const guessRgb = renderedRgb(modeGuess);
  const exact = sameRgb(targetRgb, guessRgb);
  const distance = colorDistance(mode, targetRgb, guessRgb);
  const accuracy = distanceToAccuracy(mode, distance, exact);
  const hueDelta = Math.abs(wrapHue(modeTarget.h) - wrapHue(modeGuess.h));
  const errors = { h: Math.min(hueDelta, 360 - hueDelta), s: Math.abs(modeTarget.s - modeGuess.s), l: Math.abs(modeTarget.l - modeGuess.l) };
  return { exact, distance, accuracy, points: accuracyToPoints(accuracy), targetRgb, guessRgb, target: modeTarget, guess: modeGuess, errors };
}

export function revealStartColor(mode: ModeId, { target, targetRgb, guessRgb }: Pick<ReturnType<typeof evaluateColor>, "target" | "targetRgb" | "guessRgb">): Hsl {
  // Start from a third swatch, staying on the active channel for single-channel modes.
  const candidates = mode === "saturation"
    ? [0, 30, 65, 100].map(s => ({ ...target, s }))
    : [50, 28, 72, 15, 85].map(l => ({ h: target.h, s: mode === "mono" ? target.s : 0, l }));
  const gap = (a: RGB, b: RGB) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  let best = candidates[0]!;
  let bestGap = -1;
  for (const color of candidates) {
    const rgb = renderedRgb(color);
    const distance = Math.min(gap(rgb, targetRgb), gap(rgb, guessRgb));
    if (distance >= .14) return color;
    if (distance > bestGap) { best = color; bestGap = distance; }
  }
  return best;
}

export function interpolateColor(mode: ModeId, source: Hsl, target: Hsl, progress: number): Hsl {
  if (progress >= 1) return target;
  if (progress <= 0) return source;
  const lerp = (a: number, b: number) => a + (b - a) * progress;
  if (mode === "mono") return { ...target, l: lerp(source.l, target.l) };
  if (mode === "saturation") return { ...target, s: lerp(source.s, target.s) };
  const shortHue = ((wrapHue(target.h) - wrapHue(source.h) + 540) % 360) - 180;
  return { h: wrapHue(source.h + shortHue * progress), s: lerp(source.s, target.s), l: lerp(source.l, target.l) };
}

export function highestMilestone(accuracy: number, perfect: boolean) {
  return perfect ? 100 : accuracy >= 95 ? 95 : accuracy >= 90 ? 90 : accuracy >= 80 ? 80 : 0;
}
