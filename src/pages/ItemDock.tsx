import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { ColorAudio } from "../lib/color-audio";
import type { HandId } from "../lib/color-room";
import { CARD_LOOKS, byKind, layoutHand } from "../lib/item-cards";
import { ItemIcon } from "./ColorItems";

/** Long enough to see the score settle first. */
const OFFER_DELAY = 420;

type Place = "hand" | "raised" | "offer";
type Pose = { place: Place; x: number; y: number; scale: number; z: number };
type Card = { uid: number; id: HandId; offered: boolean };
type Info = { name: string; description: string };

const css = ({ x, y, scale }: Omit<Pose, "place" | "z">, tilt = 0) => `translate3d(${x}px, ${y}px, 0) perspective(900px) rotateX(${tilt}deg) scale(${scale})`;
const between = (a: number, b: number, share: number) => a + (b - a) * share;

/** Drawn like a card by hand: it slides clear of its neighbors first, then comes forward and settles. */
function travel(node: HTMLElement, from: Pose, to: Pose, start: string) {
  const at = (share: number, lift = 0, grow = 1) => ({ x: between(from.x, to.x, share), y: between(from.y, to.y, share) + lift, scale: between(from.scale, to.scale, share) * grow });
  const [frames, duration, front] = from.place === to.place ? [[], 380, 0] as const
    : to.place === "raised" ? [[
      { offset: .34, transform: css({ ...at(.5), x: from.x, scale: from.scale * 1.03 }, 5), easing: "cubic-bezier(.3,0,.3,1)" },
      { offset: .74, transform: css(at(1, -16, 1.05), -7), easing: "cubic-bezier(.4,0,.3,1)" },
    ], 620, .34] as const
    : from.place === "offer" ? [[
      { offset: .24, transform: css(at(0, -26, 1.05), -8), easing: "cubic-bezier(.55,0,.35,1)" },
      { offset: .78, transform: css(at(1, -34, 1.1), 7), easing: "cubic-bezier(.4,0,.4,1)" },
    ], 780, .78] as const
    : [[{ offset: .72, transform: css(at(1, 7, .98), 4), easing: "ease-out" }], 440, .5] as const;
  node.animate([{ transform: start, easing: "cubic-bezier(.3,.1,.3,1)" }, ...frames, { transform: css(to) }], { duration, easing: "linear" });
  if (front) node.animate([{ zIndex: from.z }, { offset: front, zIndex: from.z }, { offset: front + .001, zIndex: to.z }, { zIndex: to.z }], { duration });
}

function GlassCard({ id, info, pose, order, count, buried, off, still, pressed, disabled, gone, onPick }: {
  id: HandId; info: Info; pose: Pose; order: number; count?: number; buried?: boolean; off?: boolean; still: boolean; pressed?: boolean; disabled?: boolean; gone?: boolean; onPick: () => void;
}) {
  const node = useRef<HTMLDivElement>(null), glass = useRef<HTMLDivElement>(null);
  const last = useRef<Pose>(undefined);
  const { place, x, y, scale, z } = pose;
  useLayoutEffect(() => {
    const card = node.current!, from = last.current, to = { place, x, y, scale, z };
    last.current = to;
    if (still) return;
    if (!from) {
      const low = place === "hand" ? { ...to, y: 40 } : { ...to, y: y + 70, scale: scale * .86 };
      card.animate([{ opacity: 0, transform: css(low, place === "hand" ? 0 : 24) }, { opacity: 1, offset: .55 }, { transform: css(to) }],
        { duration: place === "hand" ? 420 : 560, delay: place === "hand" ? order * 28 : OFFER_DELAY + order * 110, easing: "cubic-bezier(.2,.8,.25,1)", fill: "backwards" });
      return;
    }
    if (from.place === place && from.x === x && from.y === y && from.scale === scale) return;
    const running = card.getAnimations().length > 0;
    const start = running ? getComputedStyle(card).transform : css(from);
    if (running) card.getAnimations().forEach(animation => animation.cancel());
    travel(card, from, to, start);
  }, [place, x, y, scale, z, still, order]);

  const { tints, texture } = CARD_LOOKS[id];
  const tilt = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse" || still) return;
    const box = event.currentTarget.getBoundingClientRect();
    const across = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), down = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    const { style } = glass.current!;
    style.setProperty("--tilt-x", `${(.5 - down) * 15}deg`);
    style.setProperty("--tilt-y", `${(across - .5) * 19}deg`);
    style.setProperty("--light-x", `${across * 100}%`);
    style.setProperty("--light-y", `${down * 100}%`);
    glass.current!.dataset.lit = "";
  };
  const rest = () => {
    delete glass.current!.dataset.lit;
    for (const name of ["--tilt-x", "--tilt-y", "--light-x", "--light-y"]) glass.current!.style.removeProperty(name);
  };
  return (
    <div ref={node} className="gc" data-card={id} data-place={place} data-off={off || undefined} data-buried={buried || undefined} data-gone={gone || undefined} style={{ transform: css(pose), zIndex: z, "--tint-a": tints[0], "--tint-b": tints[1], "--texture": texture } as CSSProperties}>
      <div className="gc-body" ref={glass}>
        <div className="gc-pane" />
        <div className="gc-texture" />
        <div className="gc-holo" />
        <div className="gc-edge" />
        <ItemIcon id={id} />
        {count && <span className="gc-count" aria-hidden="true">{count}</span>}
        <p className="gc-text" aria-hidden={place === "hand"}><strong>{info.name}</strong><span>{info.description}</span></p>
      </div>
      <button type="button" className="gc-hit" aria-label={place === "hand" ? info.name : `${info.name}. ${info.description}`} aria-pressed={pressed} disabled={disabled} onClick={onPick} onPointerMove={tilt} onPointerLeave={rest} />
    </div>
  );
}

/**
 * The screen the hand belongs to is replaced at once, so a copy of the hand sinks out of view
 * while the next screen comes in.
 */
function sinkAway(dock: HTMLElement) {
  const app = dock.closest(".cm-app"), cards = [...dock.querySelectorAll<HTMLElement>(".gc")];
  if (!app || !cards.length) return;
  const poses = cards.map(card => { const { transform, opacity } = getComputedStyle(card); return { transform, opacity }; });
  const veils = [".cm-dock-shade", ".cm-dock-dim", ".cm-dock-pass", ".cm-dock-aside", ".cm-dock-actions"];
  const shown = veils.map(name => { const veil = dock.querySelector(name); return veil ? getComputedStyle(veil).opacity : "0"; });
  const copy = dock.cloneNode(true) as HTMLElement;
  copy.dataset.leaving = "";
  copy.inert = true;
  copy.ariaHidden = "true";
  app.append(copy);
  veils.forEach((name, index) => copy.querySelector(name)?.animate([{ opacity: shown[index]!, visibility: "visible" }, { opacity: 0, visibility: "visible" }], { duration: 240, easing: "ease-out", fill: "forwards" }));
  const middle = (cards.length - 1) / 2;
  const sinking = [...copy.querySelectorAll<HTMLElement>(".gc")].map((card, index) => {
    const { transform, opacity } = poses[index]!;
    const drop = card.dataset.place === "hand" ? card.offsetHeight * .62 : 90;
    return card.animate([
      { transform, opacity },
      { offset: .55, opacity },
      { transform: `translateY(${drop}px) ${transform === "none" ? "" : transform}`, opacity: 0 },
    ], { duration: 300, delay: Math.abs(index - middle) / Math.max(1, middle) * 50, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "both" }).finished;
  });
  void Promise.allSettled(sinking).then(() => copy.remove());
  return () => copy.remove();
}

/** Keeps each card the same card while it moves from the offer into the hand and out again. */
function follow(known: readonly Card[], items: readonly HandId[], offer: readonly HandId[], spent: number | undefined, fresh: () => number): Card[] {
  const left = { true: [...offer], false: [...items] };
  const claim = (id: HandId, offered: boolean) => {
    const list = left[`${offered}`], index = list.indexOf(id);
    if (index < 0) return false;
    list.splice(index, 1);
    return true;
  };
  // When one of several alike has gone, it is the one that was picked up.
  const kept = [...known].sort((a, b) => Number(a.uid === spent) - Number(b.uid === spent)).filter(card => claim(card.id, card.offered));
  return [...kept, ...left.false.map(id => ({ uid: fresh(), id, offered: false })), ...left.true.map(id => ({ uid: fresh(), id, offered: true }))]
    .sort((a, b) => Number(a.offered) - Number(b.offered) || byKind(a.id, b.id) || a.uid - b.uid);
}

const viewport = () => ({ width: document.documentElement.clientWidth, height: window.innerHeight });

/**
 * The hand along the bottom of the screen, and the cards on offer above it.
 * `actions` is what can be done with the raised card; `isOff` greys out cards that can't be played now.
 */
export default function ItemDock({ items, offer = [], info, isOff, actions, aside, still, audio, onTake, onDecline }: {
  items: readonly HandId[]; offer?: readonly HandId[]; info: (id: HandId) => Info; isOff?: (id: HandId) => unknown;
  actions?: (id: HandId, close: () => void) => ReactNode; /** Shown above the cards on offer. */ aside?: ReactNode; still: boolean; audio: ColorAudio; onTake?: (id: HandId) => void; onDecline?: () => void;
}) {
  const [{ width, height }, setSize] = useState(viewport);
  useEffect(() => {
    const measure = () => setSize(viewport());
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, []);

  const known = useRef<readonly Card[]>([]);
  const next = useRef(1);
  const spent = useRef<number>(undefined);
  const cards = known.current = follow(known.current, items, offer, spent.current, () => next.current++);
  const hand = cards.filter(card => !card.offered), offered = cards.filter(card => card.offered);
  const choosing = offered.length > 0;

  const [selected, setSelected] = useState<number>();
  const picked = choosing ? undefined : hand.find(card => card.uid === selected);
  const dock = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDivElement>(null);
  const close = () => setSelected(undefined);
  const calm = useRef(still);
  calm.current = still;
  const undo = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const node = dock.current!;
    // Development mounts everything twice; the first goodbye is not one.
    undo.current?.();
    return () => { if (!calm.current) undo.current = sinkAway(node); };
  }, []);

  // The card rises to just above its buttons, however many rows those take.
  const [measured, setMeasured] = useState<{ uid: number; height: number }>();
  useLayoutEffect(() => {
    const height = row.current?.offsetHeight ?? 0;
    if (picked && (measured?.uid !== picked.uid || measured.height !== height)) setMeasured({ uid: picked.uid, height });
  });

  useEffect(() => {
    if (!picked) return;
    const away = (event: globalThis.PointerEvent) => { if (!dock.current?.contains(event.target as Node)) setSelected(undefined); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setSelected(undefined); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", escape); };
  }, [picked]);

  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!choosing) return;
    setLeaving(false);
    setSelected(undefined);
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, [choosing]);
  // Only one card can be taken. The rest sink away while it travels to the hand.
  const [passed, setPassed] = useState<readonly { card: Card; pose: Pose }[]>([]);
  useEffect(() => {
    if (!passed.length) return;
    const timer = setTimeout(() => setPassed([]), 280);
    return () => clearTimeout(timer);
  }, [passed]);
  const decline = () => {
    if (still) { onDecline?.(); return; }
    setLeaving(true);
    setTimeout(() => onDecline?.(), 240);
  };

  const small = width < 620;
  const card = small ? { width: 164, height: 228, scale: .5, sink: 30 } : { width: 184, height: 256, scale: .54, sink: -14 };
  const shown = card.height * card.scale - card.sink;
  const spots = layoutHand(hand.map(({ id }) => id), Math.min(width - 24, 940), card.width * card.scale);
  const gap = small ? 14 : 30;
  const offerScale = Math.min(small ? 1 : 1.12, (width - 32 - gap) / (2 * card.width));
  const offerBottom = Math.round(height / 2 - card.height * offerScale / 2);

  const countOf = (item: Card, index: number) => {
    // With the front card raised, the one behind it speaks for the pile.
    const speaks = picked && cards[index + 1] === picked && picked.id === item.id ? index + 1 : index;
    const left = (spots[speaks]!.count ?? 0) - (picked?.id === item.id ? 1 : 0);
    return left > 1 ? left : undefined;
  };
  const poseOf = (item: Card, index: number): Pose => {
    if (item.offered) {
      const place = index - hand.length - (offered.length - 1) / 2;
      return { place: "offer", x: place * (card.width * offerScale + gap), y: -offerBottom + (leaving ? 36 : 0), scale: offerScale, z: 300 + index };
    }
    const x = spots[index]!.x;
    if (item !== picked || measured?.uid !== item.uid) return { place: "hand", x, y: card.sink, scale: card.scale, z: 10 + index };
    // Drifts toward the middle, and never past the edge of a narrow screen.
    const edge = Math.max(0, (width - card.width) / 2 - 12);
    return { place: "raised", x: Math.max(-edge, Math.min(edge, x * .4)), y: -(shown + 14 + (measured.height ? measured.height + 14 : 0)), scale: 1, z: 250 };
  };

  return (
    <div className="cm-dock" ref={dock} data-cards={cards.length || undefined} data-choosing={choosing && !leaving || undefined} data-raised={!!picked || undefined} style={{ "--card-w": `${card.width}px`, "--card-h": `${card.height}px`, "--hand-h": `${shown}px` } as CSSProperties}>
      <div className="cm-dock-shade" />
      <div className="cm-dock-dim" />
      {/* Tab stays among the cards on offer. */}
      <div ref={dialog} tabIndex={-1} className="cm-dock-cards" role={choosing ? "dialog" : "group"} aria-modal={choosing || undefined} aria-label={choosing ? "얻은 카드 중 하나 고르기" : "아이템 카드"} onKeyDown={event => {
        if (!choosing || event.key !== "Tab") return;
        const stops = [...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled")];
        const at = stops.indexOf(document.activeElement as HTMLElement);
        event.preventDefault();
        stops[(at + (event.shiftKey ? (at < 0 ? 0 : -1) : 1) + stops.length) % stops.length]?.focus();
      }}>
        {cards.map((item, index) => (
          <GlassCard key={item.uid} id={item.id} info={info(item.id)} pose={poseOf(item, index)} order={item.offered ? index - hand.length : index} count={item.offered || item === picked ? undefined : countOf(item, index)} buried={!item.offered && item !== picked && spots[index]!.buried && cards[index + 1] !== picked}
            off={!item.offered && !!isOff?.(item.id)} still={still} pressed={item.offered ? undefined : item === picked} disabled={item.offered ? leaving : choosing} onPick={() => {
              if (item.offered) {
                if (!still) setPassed(offered.filter(other => other !== item).map(card => { const pose = poseOf(card, cards.indexOf(card)); return { card, pose: { ...pose, y: pose.y + 36 } }; }));
                known.current = known.current.map(other => other.uid === item.uid ? { ...other, offered: false } : other);
                audio.playItem(item.id, .6);
                onTake?.(item.id);
                return;
              }
              spent.current = item.uid;
              setSelected(item === picked ? undefined : item.uid);
            }} />
        ))}
        {passed.map(({ card, pose }) => <GlassCard key={card.uid} id={card.id} info={info(card.id)} pose={pose} order={0} still={still} disabled gone onPick={() => {}} />)}
        {choosing && aside && <div className="cm-dock-aside" inert={leaving} style={{ insetBlockEnd: offerBottom + card.height * offerScale + 26 }}>{aside}</div>}
        {choosing && <button type="button" className="cm-dock-pass" disabled={leaving} style={{ insetBlockEnd: offerBottom - 72 }} onClick={decline}>포기하고 넘어가기</button>}
      </div>
      {picked && <div className="cm-dock-actions" key={picked.uid} ref={row} aria-live="polite">{actions?.(picked.id, close)}</div>}
    </div>
  );
}
