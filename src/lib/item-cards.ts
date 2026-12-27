import { ITEM_IDS } from "./color-items.ts";
import { ATTACK_IDS, type HandId } from "./color-room.ts";

const lines = (angle: number, gap: number, width = 1) => `repeating-linear-gradient(${angle}deg, #fff 0 ${width}px, transparent ${width}px ${gap}px)`;
const rings = (at: string, gap: number, width = 1) => `repeating-radial-gradient(circle at ${at}, #fff 0 ${width}px, transparent ${width}px ${gap}px)`;
const dots = (gap: number, size: number, at = "0 0") => `radial-gradient(circle, #fff ${size}px, transparent ${size + .6}px) ${at} / ${gap}px ${gap}px`;

/** Two tints for the glass and the pattern etched into it. All of it is drawn very faintly. */
export const CARD_LOOKS: Record<HandId, { tints: readonly [string, string]; texture: string }> = {
  outline: { tints: ["#5fd9b4", "#4aa3d8"], texture: rings("76% 60%", 17) },
  afterimage: { tints: ["#e36a9f", "#4fc3dd"], texture: lines(90, 26, 12) },
  study: { tints: ["#e79a66", "#c97a86"], texture: lines(135, 8) },
  sample: { tints: ["#d96767", "#e0bf62"], texture: `${lines(0, 18)}, ${lines(90, 18)}` },
  blank: { tints: ["#e4e6ec", "#c3cfe0"], texture: "linear-gradient(160deg, transparent 45%, #fff 100%)" },
  vanishing: { tints: ["#7f74e6", "#cf74ab"], texture: "repeating-conic-gradient(from 0deg at 50% 42%, #fff 0 .7deg, transparent .7deg 11deg)" },
  overpaint: { tints: ["#e0735f", "#3fb5a4"], texture: `${lines(172, 31, 11)}, ${lines(169, 19, 2)}` },
  gilding: { tints: ["#e6c05a", "#c98f4a"], texture: "conic-gradient(from 20deg at 68% 58%, #fff 0 38deg, transparent 38deg 96deg, #fff8 96deg 150deg, transparent 150deg 214deg, #fff 214deg 262deg, transparent 262deg 318deg, #fff6 318deg)" },
  exposure: { tints: ["#f2dfb0", "#e09a5c"], texture: `radial-gradient(circle at 72% 64%, #fff, transparent 58%), ${rings("72% 64%", 34)}` },
  diptych: { tints: ["#5d8ae6", "#df9058"], texture: "linear-gradient(90deg, #fff 50%, transparent 50%)" },
  critique: { tints: ["#48c9b2", "#8fa3e8"], texture: lines(0, 15) },
  signature: { tints: ["#dc5151", "#b8455f"], texture: `${lines(90, 44)}, ${lines(0, 5)}` },
  aperture: { tints: ["#5268c9", "#7fb4e0"], texture: "repeating-conic-gradient(from 12deg at 68% 62%, #fff 0, transparent 58deg, transparent 60deg)" },
  pointillism: { tints: ["#db7a68", "#5aa77f"], texture: `${dots(16, 1.7)}, ${dots(16, 1, "8px 8px")}` },
  complement: { tints: ["#4a6fe0", "#e69a3c"], texture: "linear-gradient(118deg, #fff 50%, transparent 50%)" },
  print: { tints: ["#3fa9cb", "#d765a0"], texture: "repeating-radial-gradient(ellipse 60% 130% at -12% 58%, #fff 0 1.5px, transparent 1.5px 13px)" },
  croquis: { tints: ["#b98468", "#9a6fc4"], texture: `${lines(118, 23, 1.5)}, ${lines(124, 37)}` },
  fresco: { tints: ["#c9825f", "#5aa59b"], texture: `${dots(23, 1.2)}, ${dots(37, 2.2, "9px 14px")}, ${dots(53, 3.4, "21px 5px")}` },
  varnish: { tints: ["#a5e6da", "#bfb2ea"], texture: "linear-gradient(118deg, transparent 22%, #fff 22% 38%, transparent 38% 46%, #fff 46% 51%, transparent 51%)" },
};

const ORDER: readonly HandId[] = [...ATTACK_IDS, ...ITEM_IDS, "varnish"];
export const byKind = (a: HandId, b: HandId) => ORDER.indexOf(a) - ORDER.indexOf(b);
export const sortHand = (hand: readonly HandId[]) => [...hand].sort(byKind);

/** Beyond this many of a kind, the rest of the pile hides behind the front ones. */
const PILE = 3;

/**
 * Where each card's middle goes, measured from the middle of the screen. As a hand outgrows the
 * width, cards of one kind close up first, so the edge that tells kinds apart stays in view.
 */
export function layoutHand(sorted: readonly HandId[], width: number, card: number): { x: number; count?: number; buried: boolean }[] {
  const nth = sorted.map((id, index) => index - sorted.indexOf(id));
  const kinds = nth.filter(place => place === 0).length - 1;
  const doubles = nth.filter(place => place > 0 && place < PILE).length;
  const room = Math.max(0, width - card);
  let wide = card * .62, close = card * .43;
  if (kinds * wide + doubles * close > room) close = Math.max(3, Math.min(close, (room - kinds * wide) / Math.max(1, doubles)));
  if (kinds * wide + doubles * close > room) wide = Math.max(0, (room - doubles * close) / Math.max(1, kinds));
  let x = 0;
  const xs = nth.map((place, index) => {
    if (index) x += place === 0 ? wide : place < PILE ? close : 0;
    return x;
  });
  return xs.map((at, index) => {
    const count = nth[index]! + 1, front = sorted[index + 1] !== sorted[index];
    return { x: at - x / 2, buried: !front && (count >= PILE || close < card * .36), count: front && (count > PILE || (count > 1 && close < card * .36)) ? count : undefined };
  });
}
