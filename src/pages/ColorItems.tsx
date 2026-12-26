import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ColorAudio } from "../lib/color-audio";
import { CHANNELS, type Channel, type ModeId } from "../lib/color-game";
import { ITEMS, canUseItem, signatureClash, type Advice, type ItemEffect, type ItemId } from "../lib/color-items";
import { handItem, isHelper, type HandId } from "../lib/color-room";

const point = (radius: number, degrees: number) => {
  const angle = degrees * Math.PI / 180;
  return `${(16 + radius * Math.cos(angle)).toFixed(2)} ${(16 + radius * Math.sin(angle)).toFixed(2)}`;
};
const arc = (from: number, to: number) => `M${point(11, from)}A11 11 0 0 1 ${point(11, to)}`;
const circle = (x: number, radius: number) => `M${x + radius} 16A${radius} ${radius} 0 1 1 ${x - radius} 16A${radius} ${radius} 0 1 1 ${x + radius} 16`;

// Every icon is a set of single strokes, so each can be drawn on and undone line by line.
const STROKES: Record<HandId, readonly string[]> = {
  outline: [arc(-80, 15), arc(32, 74), arc(96, 188), arc(206, 226), arc(240, 266)],
  afterimage: [circle(11, 8), circle(16, 8), circle(21, 8)],
  study: ["M6 6H26V26H6Z", "M26 6 6 26", "M26 11 11 26", "M26 16 16 26", "M26 21 21 26"],
  sample: ["M10 10H22V22H10Z", "M16 3V7", "M16 25V29", "M3 16H7", "M25 16H29"],
  blank: ["M6 12V6H12", "M20 6H26V12", "M26 20V26H20", "M12 26H6V20"],
  vanishing: ["M3 12H29", "M3 27 16 12", "M11.5 27 16 12", "M20.5 27 16 12", "M29 27 16 12"],
  overpaint: [circle(16, 11), "M2 20C9 15 21 18 30 11", "M2 17.5C9 12.5 21 15.5 30 8.5", "M2 22.5C9 17.5 21 20.5 30 13.5", "M4 24.2C11 19.8 21 22.6 28 17"],
  gilding: ["M20 8.8 16 4 6 16 16 28 20 23.2", "M20 8.8V23.2", "M20 8.8 13 14.5 20 23.2"],
  exposure: [circle(16, 12), ...[0, 60, 120, 180, 240, 300].map(angle => `M${point(12, angle)}L${point(5.5, angle + 72)}`)],
  aperture: [circle(16, 12), circle(16, 3.5), ...[45, 135, 225, 315].map(angle => `M${point(12, angle)}L${point(5.5, angle)}`)],
  pointillism: ["M7 9h.01", "M16 6h.01", "M25 10h.01", "M11 16h.01", "M20 15h.01", "M6 23h.01", "M15 25h.01", "M25 22h.01"],
  complement: ["M14.5 4.5A11.5 11.5 0 0 0 14.5 27.5Z", "M17.5 4.5A11.5 11.5 0 0 1 17.5 27.5Z", "M17.5 9.5H25", "M17.5 14H28.5", "M17.5 18.5H28", "M17.5 23H24.5"],
  print: ["M16 3V29", "M12.5 8V24H4Z", "M19.5 8V24H28Z"],
  croquis: ["M4 21C8 7 13 5 12 14S15 25 19 15 26 7 28 12", "M6 28H24"],
  diptych: ["M14 7V27L4 24V4Z", "M18 7V27L28 24V4Z"],
  critique: ["M4 6H28V22H15L9 28V22H4Z", "M9.5 11.5H22.5", "M9.5 16.5H17.5"],
  signature: ["M6 6H26V26H6Z", "M11.5 11V21", "M11.5 16H16.5", "M21 11V21", "M16.5 11V21"],
  varnish: ["M16 4C21 11 25 15 25 20A9 9 0 0 1 7 20C7 15 11 11 16 4Z", "M11.5 20A4.5 4.5 0 0 0 16 24.5"],
  fresco: ["M5 5H27V27H5Z", "M12 5 16 12 10 18 15 27", "M16 12 21 15 27 13", "M10 18 5 17"],
};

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
    case "critique": return <>{Object.entries(effect.advice).map(([channel, advice]) => (
      <span className="cm-item-direction" key={channel}>{CHANNELS[channel as Channel].name} {adviceText(advice, mirrored)}</span>
    ))}</>;
    default: return <>{fallback}</>;
  }
}

/** What the used item says about this slider, drawn over its track. */
function SliderMark({ channel, effect }: { channel: Channel; effect?: ItemEffect }) {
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

export function SliderMarks({ channel, effects = [] }: { channel: Channel; effects?: readonly ItemEffect[] }) {
  // An older arrow points from where the slider no longer is.
  const latest = effects.map(effect => effect.id).lastIndexOf("vanishing");
  return effects.map((effect, index) => effect.id === "vanishing" && index !== latest ? null : <SliderMark key={index} channel={channel} effect={effect} />);
}

export function ItemTray({ mode, rule, slots, items, used, busy, info = id => isHelper(id) ? ITEMS[id] : handItem(id), mirrored, onUse }: { mirrored?: boolean; mode: ModeId; rule: string; slots: number; items: readonly HandId[]; info?: (id: HandId) => { name: string; description: string }; used: readonly ItemEffect[]; busy?: boolean; onUse: (index: number) => void }) {
  const [selected, setSelected] = useState<number>();
  const tray = useRef<HTMLElement>(null);
  const picked = selected === undefined ? undefined : items[selected];
  const usedIds = used.map(effect => effect.id);
  const signed = usedIds.includes("signature") ? "서명한 라운드에는 다른 아이템을 쓸 수 없어요" : "다른 아이템을 쓴 라운드에는 서명할 수 없어요";
  const spent = !!picked && isHelper(picked) && !canUseItem(picked, mode, used);
  return (
    <section className="cm-items" aria-label="아이템" ref={tray} tabIndex={-1}>
      <div className="cm-item-slots">
        {Array.from({ length: slots }, (_, index) => {
          const id = items[index];
          return id
            ? <button key={index} type="button" className="cm-item-slot" aria-pressed={selected === index} aria-label={info(id).name} title={info(id).name}
                onClick={() => setSelected(selected === index ? undefined : index)}><ItemIcon id={id} /></button>
            : <span key={index} className="cm-item-slot" aria-hidden="true" />;
        })}
      </div>
      <div className="cm-item-info">
        <div>
          {picked ? <p><strong>{info(picked).name}</strong><span>{picked && isHelper(picked) && signatureClash(picked, usedIds) ? signed : spent ? "이번 라운드에는 더 써도 효과가 없어요" : info(picked).description}</span></p>
            : <p><span>{items.length && usedIds.includes("signature") ? signed : items.length ? "여러 개를 함께 쓸 수 있어요" : used.length ? "남은 아이템이 없어요" : rule}</span></p>}
        </div>
        {picked && isHelper(picked) && <button type="button" className="cm-action" disabled={busy || spent} onClick={() => {
          tray.current?.focus({ preventScroll: true });
          setSelected(undefined);
          onUse(selected!);
        }}>쓰기</button>}
      </div>
      <ul className="cm-item-used" role="status" aria-label="이번 라운드에 쓴 아이템">
        {used.map((effect, index) => <li key={index}><ItemIcon id={effect.id} motion="draw" /><strong>{ITEMS[effect.id].name}</strong><span data-item-finding><Finding effect={effect} mirrored={mirrored} fallback={info(effect.id).description} /></span></li>)}
      </ul>
    </section>
  );
}

function ItemChoice({ id, onClick }: { id: ItemId; onClick: () => void }) {
  return <button type="button" className="cm-item-choice" onClick={onClick}><ItemIcon id={id} motion="draw" /><span><strong>{ITEMS[id].name}</strong><small>{ITEMS[id].description}</small></span></button>;
}

export function ItemReward({ slots, grew, offer, gained, items, audio, onTake, onDecline }: {
  slots: number; grew: boolean; offer: readonly ItemId[]; gained: readonly ItemId[]; items: readonly ItemId[]; audio: ColorAudio; onTake: (id: ItemId, replace?: number) => void; onDecline: (id: ItemId) => void;
}) {
  const [choice, setChoice] = useState<ItemId>();
  const sounded = useRef<readonly ItemId[]>([]);
  useEffect(() => {
    const fresh = gained.filter(id => !sounded.current.includes(id));
    sounded.current = [...sounded.current, ...fresh];
    fresh.forEach((id, index) => setTimeout(() => audio.playItem(id, .6), index * 350));
  }, [audio, gained]);

  const full = items.length >= slots;
  const incoming = full && offer.length === 1 ? offer[0] : choice;
  let body: ReactNode;
  if (!offer.length && !gained.length && !grew) return null;
  if (!offer.length) body = null;
  else if (full && incoming) body = <>
    <div className="cm-item-gained"><ItemIcon id={incoming} motion="draw" /><p><strong>{ITEMS[incoming].name}</strong><span>{ITEMS[incoming].description}</span></p></div>
    <h2>무엇과 바꿀까요?</h2>
    <div className="cm-item-choices" data-count={items.length}>{items.map((id, index) => <ItemChoice key={index} id={id} onClick={() => { setChoice(undefined); onTake(incoming, index); }} />)}</div>
    <button type="button" className="cm-daily-text-button" onClick={() => { setChoice(undefined); onDecline(incoming); }}>가져가지 않기</button>
  </>;
  else body = <>
    <h2>{full ? "남는 칸이 없어요. 먼저 넣을 것을 고르세요" : "칸이 하나 남았어요. 먼저 넣을 것을 고르세요"}</h2>
    <div className="cm-item-choices">{offer.map(id => <ItemChoice key={id} id={id} onClick={() => full ? setChoice(id) : onTake(id)} />)}</div>
  </>;
  return <section className="cm-item-reward" aria-label="얻은 아이템">
    {gained.length > 0 && <div className="cm-item-gains" role="status">{gained.map(id => <div key={id} className="cm-item-gained"><ItemIcon id={id} motion="draw" /><p><strong>{ITEMS[id].name}</strong><span>{ITEMS[id].description}</span></p></div>)}</div>}
    {body}
    {grew && <p className="cm-item-grew" role="status"><span aria-hidden="true">{Array.from({ length: slots }, (_, index) => <i key={index} data-new={index === slots - 1 || undefined} />)}</span>아이템 칸이 {slots}개로 늘었어요</p>}
  </section>;
}
