import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ColorAudio } from "../lib/color-audio";
import { CHANNELS, type Channel, type ModeId } from "../lib/color-game";
import { ITEMS, MAX_ITEMS, itemRule, type ItemEffect, type ItemId } from "../lib/color-items";

const point = (radius: number, degrees: number) => {
  const angle = degrees * Math.PI / 180;
  return `${(16 + radius * Math.cos(angle)).toFixed(2)} ${(16 + radius * Math.sin(angle)).toFixed(2)}`;
};
const arc = (from: number, to: number) => `M${point(11, from)}A11 11 0 0 1 ${point(11, to)}`;
const circle = (x: number, radius: number) => `M${x + radius} 16A${radius} ${radius} 0 1 1 ${x - radius} 16A${radius} ${radius} 0 1 1 ${x + radius} 16`;

// Every icon is a set of single strokes, so each can be drawn on and undone line by line.
const STROKES: Record<ItemId, readonly string[]> = {
  outline: [arc(-80, 15), arc(32, 74), arc(96, 188), arc(206, 226), arc(240, 266)],
  afterimage: [circle(11, 8), circle(16, 8), circle(21, 8)],
  study: ["M6 6H26V26H6Z", "M26 6 6 26", "M26 11 11 26", "M26 16 16 26", "M26 21 21 26"],
  sample: ["M10 10H22V22H10Z", "M16 3V7", "M16 25V29", "M3 16H7", "M25 16H29"],
  blank: ["M6 12V6H12", "M20 6H26V12", "M26 20V26H20", "M12 26H6V20"],
  vanishing: ["M3 12H29", "M3 27 16 12", "M11.5 27 16 12", "M20.5 27 16 12", "M29 27 16 12"],
  overpaint: [circle(16, 11), "M2 20C9 15 21 18 30 11", "M2 17.5C9 12.5 21 15.5 30 8.5", "M2 22.5C9 17.5 21 20.5 30 13.5", "M4 24.2C11 19.8 21 22.6 28 17"],
  gilding: ["M20 8.8 16 4 6 16 16 28 20 23.2", "M20 8.8V23.2", "M20 8.8 13 14.5 20 23.2"],
  exposure: [circle(16, 12), ...[0, 60, 120, 180, 240, 300].map(angle => `M${point(12, angle)}L${point(5.5, angle + 72)}`)],
};

export function ItemIcon({ id, motion }: { id: ItemId; motion?: "draw" | "undo" }) {
  return (
    <svg className="cm-item-icon" data-item={id} data-motion={motion} viewBox="0 0 32 32" aria-hidden="true">
      {STROKES[id].map((path, index) => <path key={path} d={path} pathLength={1} style={{ "--cm-stroke": index } as CSSProperties} />)}
      {id === "sample" && <circle cx="16" cy="16" r="1.4" />}
    </svg>
  );
}

const reading = (channel: Channel, value: number) => `${value}${CHANNELS[channel].unit}`;
const arrows = { [-1]: ["←", "내리기"], 0: ["=", "그대로"], 1: ["→", "올리기"] } as const;

function Finding({ effect }: { effect: ItemEffect }) {
  switch (effect.id) {
    case "outline": return <>{CHANNELS[effect.channel].name} {effect.from}–{reading(effect.channel, effect.to)}</>;
    case "sample": return <>{CHANNELS[effect.channel].name} {reading(effect.channel, effect.value)}</>;
    case "study": return <>쓴 순간의 정확도 {effect.accuracy}</>;
    case "vanishing": return <>{Object.entries(effect.directions).map(([channel, direction]) => (
      <span className="cm-item-direction" key={channel}>{CHANNELS[channel as Channel].name} <span aria-hidden="true">{arrows[direction][0]}</span><span className="sr-only">{arrows[direction][1]}</span></span>
    ))}</>;
    default: return <>{ITEMS[effect.id].description}</>;
  }
}

/** What the used item says about this slider, drawn over its track. */
export function SliderMarks({ channel, effect }: { channel: Channel; effect?: ItemEffect }) {
  const at = (value: number) => ({ "--cm-at": value / CHANNELS[channel].max });
  if (effect?.id === "outline" && effect.channel === channel)
    return <span className="cm-mark cm-mark--range" aria-hidden="true" style={{ ...at(effect.from), "--cm-to": effect.to / CHANNELS[channel].max } as CSSProperties} />;
  if (effect?.id === "sample" && effect.channel === channel)
    return <span className="cm-mark cm-mark--point" aria-hidden="true" style={at(effect.value) as CSSProperties} />;
  const direction = effect?.id === "vanishing" ? effect.directions[channel] : undefined;
  if (effect?.id === "vanishing" && direction !== undefined)
    return <span className="cm-mark cm-mark--arrow" aria-hidden="true" style={at(effect.from[channel]) as CSSProperties}>{arrows[direction][0]}</span>;
  return null;
}

export function ItemTray({ mode, items, used, onUse }: { mode: ModeId; items: readonly ItemId[]; used?: ItemEffect; onUse: (index: number) => void }) {
  const [selected, setSelected] = useState<number>();
  const tray = useRef<HTMLElement>(null);
  const picked = used || selected === undefined ? undefined : items[selected];
  return (
    <section className="cm-items" aria-label="아이템" ref={tray} tabIndex={-1}>
      <div className="cm-item-slots">
        {Array.from({ length: MAX_ITEMS }, (_, index) => {
          const id = items[index];
          return id
            ? <button key={index} type="button" className="cm-item-slot" disabled={!!used} aria-pressed={selected === index && !used} aria-label={ITEMS[id].name} title={ITEMS[id].name}
                onClick={() => setSelected(selected === index ? undefined : index)}><ItemIcon id={id} /></button>
            : <span key={index} className="cm-item-slot" aria-hidden="true" />;
        })}
      </div>
      <div className="cm-item-info">
        <div role="status">
          {used ? <><ItemIcon id={used.id} motion="undo" /><p><strong>{ITEMS[used.id].name}</strong><span data-item-finding><Finding effect={used} /></span></p></>
            : picked ? <p><strong>{ITEMS[picked].name}</strong><span>{ITEMS[picked].description}</span></p>
            : <p><span>{items.length ? "한 라운드에 하나만 쓸 수 있어요" : itemRule(mode)}</span></p>}
        </div>
        {picked && <button type="button" className="cm-action" onClick={() => { tray.current?.focus({ preventScroll: true }); onUse(selected!); }}>쓰기</button>}
      </div>
    </section>
  );
}

function ItemChoice({ id, onClick }: { id: ItemId; onClick: () => void }) {
  return <button type="button" className="cm-item-choice" onClick={onClick}><ItemIcon id={id} motion="draw" /><span><strong>{ITEMS[id].name}</strong><small>{ITEMS[id].description}</small></span></button>;
}

export function ItemReward({ offer, gained, items, audio, onTake, onDecline }: {
  offer: readonly ItemId[]; gained?: ItemId; items: readonly ItemId[]; audio: ColorAudio; onTake: (id: ItemId, replace?: number) => void; onDecline: () => void;
}) {
  const [choice, setChoice] = useState<ItemId>();
  const sounded = useRef<ItemId>(undefined);
  useEffect(() => {
    if (!gained || sounded.current === gained) return;
    sounded.current = gained;
    audio.playItem(gained, .6);
  }, [audio, gained]);

  const full = items.length >= MAX_ITEMS;
  const incoming = full && offer.length === 1 ? offer[0] : choice;
  let body: ReactNode;
  if (gained) body = <div className="cm-item-gained" role="status"><ItemIcon id={gained} motion="draw" /><p><strong>{ITEMS[gained].name}</strong><span>{ITEMS[gained].description}</span></p></div>;
  else if (!offer.length) return null;
  else if (full && incoming) body = <>
    <div className="cm-item-gained"><ItemIcon id={incoming} motion="draw" /><p><strong>{ITEMS[incoming].name}</strong><span>{ITEMS[incoming].description}</span></p></div>
    <h2>무엇과 바꿀까요?</h2>
    <div className="cm-item-choices" data-count={MAX_ITEMS}>{items.map((id, index) => <ItemChoice key={index} id={id} onClick={() => onTake(incoming, index)} />)}</div>
    <button type="button" className="cm-daily-text-button" onClick={onDecline}>가져가지 않기</button>
  </>;
  else body = <>
    <h2>하나를 고르세요</h2>
    <div className="cm-item-choices">{offer.map(id => <ItemChoice key={id} id={id} onClick={() => full ? setChoice(id) : onTake(id)} />)}</div>
  </>;
  return <section className="cm-item-reward" aria-label="얻은 아이템">{body}</section>;
}
