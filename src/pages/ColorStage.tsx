import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { ColorAudio, readSoundEnabled, saveSoundEnabled } from "../lib/color-audio";
import { CHANNELS, sliderTrack, type Channel, type Hsl } from "../lib/color-game";
import type { ItemEffect } from "../lib/color-items";
import { readMotionEnabled, saveMotionEnabled } from "../lib/color-motion";
import { renderedRgb } from "../lib/perceptual-color";
import { SliderMarks } from "./ColorItems";
import { Swatch } from "./ColorResult";

export function GameSample({ color, kind, surround, dots }: { color?: Hsl; kind: "target" | "guess"; surround?: string; dots?: boolean }) {
  return (
    <div className={`cm-sample${kind === "target" ? " cm-memory-sample" : ""}`} data-surround={surround ? "illusion" : undefined} data-dots={dots || undefined}
      style={surround ? { "--cm-surround": surround } as CSSProperties : undefined}>
      {color && <Swatch rgb={renderedRgb(color)} kind={kind} />}
    </div>
  );
}

/** Lies over the color until the player is ready to look. */
export function AfterimageVeil({ surround, onLook, children }: { surround?: string; onLook: () => void; children: ReactNode }) {
  return (
    <div className="cm-veiled">
      <div inert>{children}</div>
      <div className="cm-sample" data-surround={surround ? "illusion" : undefined}>
        <button type="button" className="cm-veil" autoFocus onClick={onLook}>눌러서 잔상 사용</button>
      </div>
    </div>
  );
}

/** Two colors in the making. The sliders move the picked one. */
export function Diptych({ color, other, side, surround, onSwitch }: { color: Hsl; other: Hsl; side: 0 | 1; surround?: string; onSwitch: () => void }) {
  return (
    <div className="cm-sample" data-surround={surround ? "illusion" : undefined} style={surround ? { "--cm-surround": surround } as CSSProperties : undefined}>
      <div className="cm-diptych" role="group" aria-label="두폭">
        {([0, 1] as const).map(index => (
          <button key={index} type="button" aria-pressed={index === side} aria-label={`${index + 1}번 색 고치기`} onClick={() => { if (index !== side) onSwitch(); }}>
            <Swatch rgb={renderedRgb(index === side ? color : other)} kind="guess" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** How far a finger may slip and still be tapping, and the width of the handle. */
const SLIP = 4, HANDLE = 16;

/**
 * A press alone never moves the handle: only a drag does, by as much as it travels, from wherever
 * on the bar it began. A stray tap on the way to another button must not undo a chosen color.
 */
function useDrag({ value, max, mirrored, off, onValue }: { value: number; max: number; mirrored?: boolean; off: boolean; onValue: (value: number) => void }) {
  const drag = useRef<{ pointer: number; x: number; y: number; value: number; moving: boolean }>(undefined);
  const [held, setHeld] = useState(false);
  const end = (event: PointerEvent) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = undefined;
    setHeld(false);
  };
  return {
    "data-held": held || undefined,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (off || drag.current || event.button) return;
      drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, value, moving: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.querySelector("input")?.focus({ preventScroll: true });
      setHeld(true);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const at = drag.current;
      if (at?.pointer !== event.pointerId) return;
      if (!at.moving) {
        const across = Math.abs(event.clientX - at.x);
        if (across < SLIP || across < Math.abs(event.clientY - at.y)) return;
        at.moving = true;
        at.x = event.clientX;
      }
      const share = (event.clientX - at.x) / (event.currentTarget.offsetWidth - HANDLE) * (mirrored ? -1 : 1);
      const next = Math.min(max, Math.max(0, Math.round(at.value + share * max)));
      if (next !== value) onValue(next);
    },
    onPointerUp: end,
    onPointerCancel: end,
    // Keeps the slider focused for the arrow keys.
    onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
  };
}

/** A mirrored slider runs right to left and hides its colors. */
export function Slider({ channel, color, effects, mirrored, left, onRelease, onChange }: { left?: number; onRelease?: () => void; channel: Channel; color: Hsl; effects?: readonly ItemEffect[]; mirrored?: boolean; onChange: (channel: Channel, value: number) => void }) {
  const { name, max, unit } = CHANNELS[channel];
  const value = color[channel];
  const drag = useDrag({ value, max, mirrored, off: left === 0, onValue: next => onChange(channel, next) });
  return (
    <div className="cm-slider-row">
      <label htmlFor={`channel-${channel}`}>{name}{left !== undefined && <small>{left}번</small>}</label>
      <div className="cm-range-wrap" data-mirrored={mirrored || undefined} {...drag}>
      <input className="cm-range" id={`channel-${channel}`} name={channel} type="range" disabled={left === 0} onBlur={onRelease} min={0} max={max} step={1}
        aria-valuetext={`${value}${unit}`} value={value} onChange={event => onChange(channel, event.currentTarget.valueAsNumber)}
        style={{ "--cm-track": mirrored ? "var(--cm-rule)" : sliderTrack(channel, color) } as CSSProperties} />
      <SliderMarks channel={channel} effects={effects} />
      </div>
    </div>
  );
}

export function Switch({ name, hint, on, onChange }: { name: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button className="cm-illusion-switch" type="button" role="switch" aria-checked={on} aria-label={`${name}. ${hint}`} onClick={() => onChange(!on)}>
      <span><strong>{name}</strong><small>{hint}</small></span>
      <span className="cm-illusion-toggle" aria-hidden="true"><span>{on ? "켜짐" : "꺼짐"}</span><i /></span>
    </button>
  );
}

export function useGamePreferences() {
  const [motionEnabled, setMotionEnabled] = useState(readMotionEnabled);
  const [soundEnabled, setSoundEnabled] = useState(readSoundEnabled);
  const [audio] = useState(() => new ColorAudio());
  useEffect(() => () => audio.close(), [audio]);
  const soundControl = <button className="cm-preference-toggle" type="button" aria-pressed={soundEnabled} onClick={() => {
    const next = !soundEnabled;
    audio.setEnabled(next);
    saveSoundEnabled(next);
    setSoundEnabled(next);
  }}>효과음 <span aria-hidden="true">{soundEnabled ? "켜짐" : "꺼짐"}</span></button>;
  const motionControl = <button className="cm-preference-toggle" type="button" aria-pressed={motionEnabled} onClick={() => {
    const next = !motionEnabled;
    saveMotionEnabled(next);
    setMotionEnabled(next);
  }}>연출 <span aria-hidden="true">{motionEnabled ? "켜짐" : "꺼짐"}</span></button>;
  return { audio, soundEnabled, reduced: !motionEnabled, soundControl, motionControl };
}
