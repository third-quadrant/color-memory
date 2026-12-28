import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { clearGained, useAccount } from "../lib/account-client";
import { AWARD_COUNT, FAMILIES, HUES, findAward, tierStanding, wonTiers, type AwardFamily, type AwardTier, type Progress, type SpecialId } from "../lib/color-awards";
import type { ColorAudio } from "../lib/color-audio";
import { formatPoints } from "../lib/color-game";
import { CARD_LOOKS } from "../lib/item-cards";
import { ItemIcon } from "./ColorItems";
import "./awards.css";

const ring = (x: number, y: number, r: number) => `M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}`;
const SPECIAL_LOOKS: Record<SpecialId, { tints: readonly [string, string]; strokes: readonly string[] }> = {
  primary: { tints: ["#f06a5a", "#5a83f0"], strokes: [ring(16, 11.5, 6.5), ring(11.5, 19.5, 6.5), ring(20.5, 19.5, 6.5)] },
  series: { tints: ["#e8b45e", "#d3705f"], strokes: ["M4 9H13V23H4Z", "M13 7.5H21V24.5H13Z", "M21 6H28V26H21Z"] },
  bare: { tints: ["#a9c8dc", "#6d8fb4"], strokes: ["M3.5 16C8.5 8 23.5 8 28.5 16C23.5 24 8.5 24 3.5 16Z", ring(16, 16, 4.6), ring(16, 16, 1.2)] },
  opus: { tints: ["#d9a55a", "#7d5bb0"], strokes: ["M4 5.5H28V26.5H4Z", "M7 8.5H25V23.5H7Z", "M7 20L13 13.5L17.5 18.5L20 16L25 21", ring(20.5, 12, 1.5)] },
  hair: { tints: ["#e8e3d2", "#cf5f63"], strokes: ["M4 14.8H28", "M4 17.2H28", "M16 5V12", "M13.5 9.5L16 12L18.5 9.5", "M16 27V20", "M13.5 22.5L16 20L18.5 22.5"] },
  spectrum: { tints: ["#62d6b4", "#b26ae0"], strokes: ["M15 6L24.5 23H5.5Z", "M2.5 18L10 15", "M19.8 14.5L29.5 12", "M20.7 16.2L29.5 16", "M21.8 18L29.5 20", "M22.9 20L29.5 24"] },
  illusion: { tints: ["#8f9bea", "#e58fb4"], strokes: ["M8 11H24", "M11.5 7.5L8 11L11.5 14.5", "M20.5 7.5L24 11L20.5 14.5", "M8 21.5H24", "M4.5 18L8 21.5L4.5 25", "M27.5 18L24 21.5L27.5 25"] },
  week: { tints: ["#f0c65f", "#59b3d9"], strokes: [0, 1, 2, 3, 4, 5, 6].map(day => `M${5 + day * 3.67} ${22 - Math.sin(day / 6 * Math.PI) * 7}V${26 - Math.sin(day / 6 * Math.PI) * 16}`) },
  comeback: { tints: ["#5fcf9c", "#e2694f"], strokes: ["M4 9L12.5 24L27 7", "M20 7H27V14"] },
  scatter: { tints: ["#79b8ec", "#df7fc6"], strokes: ["M4 16H14", "M14 16L25 5", "M14 16L28 11.5", "M14 16L28 20.5", "M14 16L25 27", "M14 8V24"] },
  rainbow: { tints: ["#ff8f7a", "#7d8cff"], strokes: [12, 9.6, 7.2, 4.8].map(r => `M${16 - r} 22A${r} ${r} 0 0 1 ${16 + r} 22`) },
  edition: { tints: ["#cfd2da", "#7fa39a"], strokes: ["M5 5H19V19H5Z", "M9 19V23H23V9H19", "M13 23V27H27V13H23"] },
  negative: { tints: ["#e6e6ea", "#5a5d70"], strokes: [ring(16, 16, 11), "M16 5V27", "M16 8.6L23.8 16.4", "M16 13L22.3 19.3", "M16 17.4L20.5 21.9", "M16 21.8L18.3 24.1", "M18.5 6.3L26.6 14.4"] },
};

const mix = (a: string, b: string, share: number) => `color-mix(in oklab, ${a} ${Math.round(share * 100)}%, ${b})`;
/** A cut stone. Each pigment has its own number of sides. */
function Stone({ tints, sides }: { tints: readonly [string, string]; sides: number }) {
  const at = (radius: number, step: number) => { const angle = (step / sides) * Math.PI * 2 - Math.PI / 2; return [50 + Math.cos(angle) * radius, 50 + Math.sin(angle) * radius] as const; };
  const points = (...list: (readonly [number, number])[]) => list.map(point => point.map(value => value.toFixed(2)).join(",")).join(" ");
  // Lit from the upper left.
  const light = (step: number, shift = 0) => .5 + .5 * Math.cos((step / sides) * Math.PI * 2 - Math.PI / 2 + Math.PI * .75 + shift);
  const tone = (value: number) => value > .55 ? mix("#fff", tints[0], (value - .55) * 1.35) : mix(tints[0], mix(tints[1], "#08080c", .72), value / .55);
  const steps = Array.from({ length: sides }, (_, index) => index);
  return (
    <svg className="aw-stone" viewBox="0 0 100 100" aria-hidden="true">
      {steps.map(step => <g key={step}>
        <polygon points={points(at(47, step), at(47, step + 1), at(33, step + .5))} fill={tone(light(step + .5))} />
        <polygon points={points(at(47, step), at(33, step + .5), at(21, step), at(33, step - .5))} fill={tone(light(step, 1.1) * .92)} />
        <polygon points={points(at(33, step + .5), at(21, step), at(21, step + 1))} fill={tone(light(step + .5, 2.5) * .85)} />
      </g>)}
      <polygon points={points(...steps.map(step => at(21, step)))} fill={mix(tints[0], tints[1], .7)} />
      <polygon points={points(at(21, sides - 1), at(21, 0), at(21, 1), [50, 50])} fill="#fff" opacity=".3" />
    </svg>
  );
}

const looksOf = (family: AwardFamily): readonly [string, string] => family.kind === "hue" ? family.hue.tints : family.kind === "item" ? CARD_LOOKS[family.item].tints : SPECIAL_LOOKS[family.special].tints;
/** 0 is not won yet, then matte, gloss, hologram, prism. */
const finishOf = (family: AwardFamily, won: number) => !won ? 0 : family.kind === "special" ? (family.hidden || family.special === "rainbow" ? 4 : 3) : won;
const isSecret = (family: AwardFamily, won: number) => !!family.hidden && !won;
const nameOf = (family: AwardFamily, won: number) => isSecret(family, won) ? "???" : family.name;

const light = (node: HTMLElement, across: number, down: number) => {
  const { style } = node;
  style.setProperty("--tilt-x", `${(.5 - down) * 24}deg`);
  style.setProperty("--tilt-y", `${(across - .5) * 30}deg`);
  style.setProperty("--light-x", `${across * 100}%`);
  style.setProperty("--light-y", `${down * 100}%`);
  node.dataset.lit = "";
};
const rest = (node: HTMLElement) => {
  delete node.dataset.lit;
  for (const name of ["--tilt-x", "--tilt-y", "--light-x", "--light-y"]) node.style.removeProperty(name);
};
const clamp = (value: number) => Math.min(1, Math.max(0, value));

type Orientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
function askToTilt() {
  const sensor = (window as { DeviceOrientationEvent?: Orientation }).DeviceOrientationEvent;
  void sensor?.requestPermission?.().catch(() => {});
}

function AwardCard({ family, won, large, still }: { family: AwardFamily; won: number; large?: boolean; still?: boolean }) {
  const body = useRef<HTMLDivElement>(null);
  const tints = looksOf(family), secret = isSecret(family, won);
  // On a phone the card in front follows the hand that holds it.
  useEffect(() => {
    if (!large || still) return;
    let level: { beta: number; gamma: number } | undefined;
    const turn = ({ beta, gamma }: DeviceOrientationEvent) => {
      if (beta === null || gamma === null || !body.current) return;
      level ??= { beta, gamma };
      light(body.current, clamp(.5 + (gamma - level.gamma) / 50), clamp(.5 + (beta - level.beta) / 50));
    };
    addEventListener("deviceorientation", turn);
    return () => removeEventListener("deviceorientation", turn);
  }, [large, still]);
  const move = (event: PointerEvent<HTMLElement>) => {
    if (still || !body.current || (event.pointerType !== "mouse" && !large)) return;
    const box = event.currentTarget.getBoundingClientRect();
    light(body.current, clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height));
  };
  const leave = () => { if (body.current) rest(body.current); };
  return (
    <div className="aw" data-award={family.id} data-finish={finishOf(family, won)} data-large={large || undefined} onPointerMove={move} onPointerLeave={leave} onPointerCancel={leave} onPointerUp={large && !still ? askToTilt : undefined}
      style={{ "--tint-a": tints[0], "--tint-b": tints[1], "--texture": family.kind === "item" ? CARD_LOOKS[family.item].texture : "none" } as CSSProperties}>
      <div className="aw-body" ref={body}>
        <div className="aw-pane" /><div className="aw-texture" />
        <div className="aw-art">
          {secret ? <span className="aw-unknown">?</span> : family.kind === "hue" ? <Stone tints={tints} sides={HUES.indexOf(family.hue) + 5} />
            : family.kind === "item" ? <ItemIcon id={family.item} />
            : <svg className="aw-lines" viewBox="0 0 32 32" aria-hidden="true">{SPECIAL_LOOKS[family.special].strokes.map(path => <path key={path} d={path} />)}</svg>}
        </div>
        <div className="aw-foil" /><div className="aw-shine" /><div className="aw-edge" />
        <p className="aw-name"><strong>{nameOf(family, won)}</strong><span>{won && family.kind !== "special" ? family.tiers[won - 1]!.label : family.kind === "hue" ? family.hue.color : family.kind === "item" ? "아이템" : "특별"}</span></p>
      </div>
    </div>
  );
}

const UNITS: Partial<Record<SpecialId, string>> = { series: "라운드", bare: "라운드", opus: "점", spectrum: "색", illusion: "번", week: "일", rainbow: "색" };
const count = (value: number) => Math.min(value, 1e9).toLocaleString("ko-KR");

function TierRow({ family, tier, progress }: { family: AwardFamily; tier: AwardTier; progress: Progress }) {
  const won = progress.awards[tier.award], standing = tierStanding(family, tier, progress);
  const unit = family.kind === "special" ? UNITS[family.special] : "번";
  const enough = standing.count >= tier.count;
  return (
    <li data-won={won ? "" : undefined}>
      <div><strong>{family.kind === "special" ? (won ? "달성" : "아직이에요") : tier.label}</strong>{won && <time dateTime={new Date(won).toISOString()}>{new Date(won).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" })}</time>}</div>
      <p>{tier.condition}</p>
      {!won && unit && <>
        <span className="aw-bar" role="img" aria-label={`${tier.count}${unit} 중 ${count(Math.min(standing.count, tier.count))}${unit}`}><i style={{ scale: `${Math.min(1, standing.count / tier.count)} 1` }} /></span>
        <small>{count(Math.min(standing.count, tier.count))} / {count(tier.count)}{unit}{standing.average !== undefined && <> · 지금 평균 <b data-short={enough || undefined}>{formatPoints(Math.floor(standing.average * 10) / 10)}</b></>}</small>
      </>}
    </li>
  );
}

function AwardDetail({ family, progress, still, onClose }: { family: AwardFamily; progress: Progress; still: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  const won = wonTiers(family, progress);
  return (
    <dialog ref={dialog} className="aw-detail" aria-labelledby="award-title" onClose={event => { event.stopPropagation(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="aw-detail-body">
        <AwardCard family={family} won={won} large still={still} />
        <div>
          <h3 id="award-title">{nameOf(family, won)}</h3>
          {isSecret(family, won) ? <p className="aw-secret">조건을 숨긴 어워드예요. 게임을 하다 보면 만날 수 있어요.</p>
            : <ol className="aw-tiers">{family.tiers.map(tier => <TierRow key={tier.award} family={family} tier={tier} progress={progress} />)}</ol>}
          <button type="button" className="cm-action" onClick={() => dialog.current?.close()}>닫기</button>
        </div>
      </div>
    </dialog>
  );
}

const SECTIONS = [["hue", "색"], ["item", "아이템"], ["special", "특별"]] as const;

export function AwardVault({ progress, still }: { progress: Progress; still: boolean }) {
  const [open, setOpen] = useState<AwardFamily>();
  return (
    <div className="aw-vault">
      <p className="aw-total"><strong>{Object.keys(progress.awards).length}</strong> / {AWARD_COUNT}</p>
      {SECTIONS.map(([kind, title]) => {
        const families = FAMILIES.filter(family => family.kind === kind);
        return (
          <section key={kind} aria-labelledby={`awards-${kind}`}>
            <h3 id={`awards-${kind}`}>{title}<small>{families.reduce((total, family) => total + wonTiers(family, progress), 0)} / {families.reduce((total, family) => total + family.tiers.length, 0)}</small></h3>
            <ul>{families.map(family => {
              const won = wonTiers(family, progress);
              return <li key={family.id}><button type="button" aria-label={`${isSecret(family, won) ? "숨은 어워드" : family.name}, ${won ? (family.kind === "special" ? "달성" : family.tiers[won - 1]!.label) : "아직 못 얻음"}`} onClick={() => setOpen(family)}>
                <AwardCard family={family} won={won} still={still} />
                {family.tiers.length > 1 && <span className="aw-pips" aria-hidden="true">{family.tiers.map((tier, index) => <i key={tier.award} data-on={index < won || undefined} />)}</span>}
              </button></li>;
            })}</ul>
          </section>
        );
      })}
      {open && <AwardDetail family={open} progress={progress} still={still} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

/** Turns over the awards just won, one at a time. `hold` keeps them back while something else needs the screen. */
export function AwardReveal({ hold, still, audio }: { hold: boolean; still: boolean; audio: ColorAudio }) {
  const { gained } = useAccount();
  const [ready, setReady] = useState(false);
  const waiting = !hold && gained.length > 0;
  useEffect(() => {
    if (!waiting) { setReady(false); return; }
    // The final score is read first.
    const timer = setTimeout(() => setReady(true), still ? 0 : 900);
    return () => clearTimeout(timer);
  }, [waiting, still]);
  return waiting && ready ? <Reveal gained={gained} still={still} audio={audio} /> : null;
}

function Reveal({ gained, still, audio }: { gained: readonly string[]; still: boolean; audio: ColorAudio }) {
  // Only the highest of each kind is shown; it stands for the ones below it.
  const [cards] = useState(() => {
    const best = new Map<AwardFamily, number>();
    for (const award of gained) { const found = findAward(award); if (found) best.set(found.family, Math.max(best.get(found.family) ?? 0, found.tier)); }
    return [...best].map(([family, tier]) => ({ family, tier }));
  });
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const card = cards[index];
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => { if (!card) clearGained(); }, [card]);
  useEffect(() => {
    if (!card) return;
    const timer = setTimeout(() => audio.play(finishOf(card.family, card.tier + 1) > 2 ? 100 : 95), still ? 0 : 620);
    return () => clearTimeout(timer);
  }, [audio, card, still]);
  let body: ReactNode;
  if (card) {
    const { family, tier } = card;
    body = (
      <div className="aw-reveal-body" key={index}>
        <p className="aw-reveal-lead">새 어워드{cards.length > 1 && <small>{index + 1} / {cards.length}</small>}</p>
        <div className="aw-flip" data-finish={finishOf(family, tier + 1)}><div className="aw-back" aria-hidden="true" /><AwardCard family={family} won={tier + 1} large still={still} /></div>
        <div className="aw-reveal-text"><h2 id="reveal-title">{family.name}{family.kind !== "special" && <> {family.tiers[tier]!.label}</>}</h2><p>{family.tiers[tier]!.condition}</p></div>
        <div className="aw-reveal-actions">
          <button type="button" className="cm-action cm-action--solid" onClick={() => index + 1 < cards.length ? setIndex(index + 1) : clearGained()}>{index + 1 < cards.length ? "다음" : "좋아요"}</button>
          {index + 1 < cards.length && <button type="button" className="cm-daily-text-button" onClick={clearGained}>모두 넘기기</button>}
        </div>
      </div>
    );
  }
  return <dialog ref={dialog} className="aw-reveal" aria-labelledby="reveal-title" data-still={still || undefined} onClose={clearGained}>{body}</dialog>;
}
