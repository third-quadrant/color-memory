import type { CSSProperties } from "react";
import { CHANNELS, type Channel, type ModeId } from "../lib/color-game";
import { ITEMS, canUseItem, signatureClash, type Advice, type ItemEffect, type ItemId } from "../lib/color-items";
import type { HandId } from "../lib/color-room";
import { FORM_MS } from "../lib/glass-dust";
import { STROKES } from "../lib/item-icons";

export function ItemIcon({ id, motion }: { id: HandId; motion?: "draw" | "undo" }) {
  return (
    <svg className="cm-item-icon" data-item={id} data-motion={motion} viewBox="0 0 32 32" aria-hidden="true">
      {STROKES[id].map((path, index) => <path key={path} d={path} pathLength={1} style={{ "--cm-stroke": index } as CSSProperties} />)}
      {id === "sample" && <circle cx="16" cy="16" r="1.4" />}
    </svg>
  );
}

const reading = (channel: Channel, value: number) => `${value}${CHANNELS[channel].unit}`;
const arrows = { [-1]: ["←", "내리기"], 0: ["=", "그대로"], 1: ["→", "올리기"] } as const;

// Words follow what is on screen, so a mirrored slider turns left and right around.
function adviceText(advice: Advice, mirrored?: boolean) {
  const side = advice > 0 === !mirrored ? "오른쪽" : "왼쪽";
  return ["맞는 것 같아", `아주 조금 ${side}`, `좀 더 ${side}`, `${side}으로 많이`][Math.abs(advice)];
}

function Finding({ effect, fallback, mirrored }: { mirrored?: boolean; effect: ItemEffect; fallback: string }) {
  switch (effect.id) {
    case "outline": return <>{CHANNELS[effect.channel].name} {effect.from}–{reading(effect.channel, effect.to)}</>;
    case "sample": return <>{CHANNELS[effect.channel].name} {reading(effect.channel, effect.value)}</>;
    case "study": return <>쓴 순간의 정확도 {effect.accuracy}</>;
    case "vanishing": return <>{Object.entries(effect.directions).map(([channel, direction]) => (
      <span className="cm-item-direction" key={channel}>{CHANNELS[channel as Channel].name} <span aria-hidden="true">{arrows[mirrored ? -direction as -1 | 0 | 1 : direction][0]}</span><span className="sr-only">{arrows[direction][1]}</span></span>
    ))}</>;
    case "critique": return <>{Object.entries(effect.advice).map(([channel, advice], index) => (
      <span className="cm-item-direction" key={channel} style={{ "--cm-line": index } as CSSProperties}>{CHANNELS[channel as Channel].name} {adviceText(advice, mirrored)}</span>
    ))}</>;
    default: return <>{fallback}</>;
  }
}

/** What the used item says about this slider, drawn over its track. */
function SliderMark({ channel, effect, use }: { channel: Channel; effect?: ItemEffect; use: number }) {
  const at = (value: number) => ({ "--cm-at": value / CHANNELS[channel].max, "--cm-form": effect && `${FORM_MS[effect.id]}ms` });
  if (effect?.id === "outline" && effect.channel === channel)
    return <span className="cm-mark cm-mark--range" data-use={use} aria-hidden="true" style={{ ...at(effect.from), "--cm-to": effect.to / CHANNELS[channel].max } as CSSProperties} />;
  if (effect?.id === "sample" && effect.channel === channel)
    return <span className="cm-mark cm-mark--point" data-use={use} aria-hidden="true" style={at(effect.value) as CSSProperties} />;
  const direction = effect?.id === "vanishing" ? effect.directions[channel] : undefined;
  if (effect?.id === "vanishing" && direction !== undefined)
    return <span className="cm-mark cm-mark--arrow" data-use={use} aria-hidden="true" style={at(effect.from[channel]) as CSSProperties}>{arrows[direction][0]}</span>;
  return null;
}

export function SliderMarks({ channel, effects = [] }: { channel: Channel; effects?: readonly ItemEffect[] }) {
  // An older arrow points from where the slider no longer is.
  const latest = effects.map(effect => effect.id).lastIndexOf("vanishing");
  return effects.map((effect, index) => effect.id === "vanishing" && index !== latest ? null : <SliderMark key={index} use={index} channel={channel} effect={effect} />);
}

export function ItemsUsed({ used, info, mirrored }: { used: readonly ItemEffect[]; info: (id: ItemId) => { description: string }; mirrored?: boolean }) {
  return (
    <ul className="cm-item-used" role="status" aria-label="이번 라운드에 쓴 아이템">
      {used.map((effect, index) => <li key={index} data-item={effect.id} style={{ "--cm-form": `${FORM_MS[effect.id]}ms` } as CSSProperties}><ItemIcon id={effect.id} /><strong>{ITEMS[effect.id].name}</strong><span data-item-finding><Finding effect={effect} mirrored={mirrored} fallback={info(effect.id).description} /></span></li>)}
    </ul>
  );
}

/** Why a card can't be played now, if it can't. */
export function unusable(id: ItemId, mode: ModeId, used: readonly ItemEffect[]) {
  if (canUseItem(id, mode, used)) return;
  const ids = used.map(effect => effect.id);
  return !signatureClash(id, ids) ? "이번 라운드에는 더 써도 효과가 없어요" : ids.includes("signature") ? "서명한 라운드에는 다른 아이템을 쓸 수 없어요" : "다른 아이템을 쓴 라운드에는 서명할 수 없어요";
}
