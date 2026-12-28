import { useEffect, type CSSProperties, type ReactNode } from "react";
import type { ColorAudio } from "../lib/color-audio";
import type { Hsl } from "../lib/color-game";
import type { ItemEffect, ItemId } from "../lib/color-items";
import { FORM_MS, shatterCard } from "../lib/glass-dust";
import { renderedRgb, rgbCss, swatchCodeInk } from "../lib/perceptual-color";
import "./glass-dust.css";

const SCRIPT = '"AreumdriFlowerTree"';

/** Breaks the raised card and lets its dust do the item's work. Call it before the card leaves the hand. */
export function castItem({ id, from, use, audio, still, onCover }: { id: ItemId; from: HTMLElement; use: number; audio: ColorAudio; still: boolean; onCover?: () => void }) {
  const app = from.closest<HTMLElement>(".cm-app");
  if (still || !app) {
    // The afterimage is heard when it is looked at.
    if (id !== "afterimage") audio.playItem(id);
    onCover?.();
    return;
  }
  audio.playGlass();
  if (id !== "afterimage") audio.playItem(id, 1, Math.max(.3, FORM_MS[id] / 1000 - .4));
  shatterCard(app, id, use, onCover);
}

/** One gold line around the color, never on it. */
const Gilt = () => <svg className="cm-gilt" aria-hidden="true"><rect x="1" y="1" pathLength={1} /></svg>;

/** What items leave around the color for the rest of the round. */
export default function StageFrame({ used, name, signable, color, children }: { used: readonly ItemEffect[]; name?: string; signable: boolean; color: Hsl; children: ReactNode }) {
  const has = (id: ItemId) => used.some(effect => effect.id === id);
  const signature = name?.trim() || "depicter";
  // The name is written the moment the card breaks, too late to start fetching its letters.
  useEffect(() => { if (signable) void document.fonts?.load(`24px ${SCRIPT}`, signature).catch(() => {}); }, [signable, signature]);
  const rgb = renderedRgb(color);
  return (
    <div className="cm-stage-frame" data-framed={has("gilding") || has("signature") || undefined} style={{ "--cm-now": rgbCss(rgb), "--cm-letters": Math.max(4, signature.length) } as CSSProperties}>
      {children}
      {has("gilding") && <Gilt />}
      {has("signature") && <>
        <span className="cm-halo" aria-hidden="true" />
        <span className="cm-sign" aria-hidden="true"><span className="cm-sign-name" data-ink={swatchCodeInk(rgb) === "#000" ? "dark" : "light"} style={{ fontFamily: `${SCRIPT}, var(--cm-serif)` }}>{signature}</span></span>
      </>}
    </div>
  );
}
