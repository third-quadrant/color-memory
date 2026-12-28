import { useState, type CSSProperties } from "react";
import "./score-boost.css";

export type BoostKind = "round" | "gilding" | "signature";
const NAMES = { round: "", gilding: "금박", signature: "서명" } as const;

type Fleck = { x: number; y: number; turn: number; size: number; delay: number; color: string };
// Evenly fanned out with some disorder, so a small burst never bunches up on one side.
function flecks(count: number, reach: number, colors: readonly string[]): Fleck[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = index * 2.39996 + Math.random() * .5, far = reach * (.4 + Math.random() * .6);
    return { x: Math.cos(angle) * far, y: Math.sin(angle) * far * .72, turn: angle * 180 / Math.PI, size: .6 + Math.random() * .9, delay: Math.random() * 60, color: colors[index % colors.length]! };
  });
}

/** One multiplier stamped behind the accuracy. Paint flies in the round's own colors, a gold line for gilding, ink for a signature. */
export function Multiplier({ kind, factor, colors, still }: { kind: BoostKind; factor: number; colors: readonly string[]; still: boolean }) {
  const [burst] = useState(() => still || !factor ? [] : kind === "round" ? flecks(8 + Math.min(factor, 4) * 4, 70 + factor * 14, colors)
    : kind === "gilding" ? [] : flecks(30, 190, ["#fff", ...colors]));
  return (
    <span className="sb" data-kind={kind} data-missed={!factor || undefined} data-still={still || undefined} aria-hidden="true">
      {!still && factor > 0 && <i className="sb-wash" style={{ "--wash": kind === "gilding" ? "#e3b04b" : colors[0] } as CSSProperties} />}
      {burst.map((fleck, index) => <i key={index} className="sb-fleck" style={{ "--x": `${fleck.x}px`, "--y": `${fleck.y}px`, "--turn": `${fleck.turn}deg`, "--size": fleck.size, "--delay": `${fleck.delay}ms`, background: fleck.color } as CSSProperties} />)}
      {kind === "gilding" && !still && <><i className="sb-ring" /><i className="sb-ring" /></>}
      <span className="sb-stamp"><b>×{factor}</b>{NAMES[kind] && <small>{NAMES[kind]}</small>}</span>
      {kind === "signature" && factor > 0 && <svg className="sb-sign" viewBox="0 0 120 26" preserveAspectRatio="none"><path pathLength={1} d="M3 17C18 3 27 4 24 15S36 22 45 10s13-5 9 4 10 6 19-1 12-4 11 1 14 5 33-9" /></svg>}
    </span>
  );
}
