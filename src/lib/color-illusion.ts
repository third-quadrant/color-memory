export type Variant = "standard" | "illusion";

const preferenceKey = "color-memory.illusion.v1";
export function readVariant(): Variant {
  try { return localStorage.getItem(preferenceKey) === "on" ? "illusion" : "standard"; }
  catch { return "standard"; }
}

export function saveVariant(variant: Variant) {
  try { localStorage.setItem(preferenceKey, variant === "illusion" ? "on" : "off"); }
  catch { /* The current session still honors the switch. */ }
}

// Matte, warm/cool surrounds vary by round, independently of the target and guess.
// Alternate the direction of the brightness contrast so there is no single correction.
const surrounds = [
  ["#dfefe7", "#48203a"],
  ["#142e53", "#f3dcc0"],
  ["#f2dfd6", "#183e36"],
  ["#52321b", "#d7e7fa"],
  ["#e7e1f5", "#364521"],
] as const;

export function illusionSurround(round: number, phase: "memory" | "reproduce") {
  return surrounds[(round - 1) % surrounds.length]?.[phase === "memory" ? 0 : 1];
}
