import type { HandId } from "./color-room";
import { playGlassSound, playItemSound } from "./item-audio";

type Sound = "tick" | "fail" | "round" | "gilding" | "signature" | "missed" | 0 | 80 | 90 | 95 | 100;
type Voice = readonly [frequency: number, delay: number, duration: number];

// Soft, short transients for counting; progressively richer phrases on lock.
const cues: Record<Exclude<Sound, "tick" | 0>, readonly Voice[]> = {
  80: [[523.25, 0, .19]],
  90: [[523.25, 0, .18], [698.46, .09, .25]],
  95: [[523.25, 0, .18], [659.25, .08, .22], [783.99, .16, .31]],
  round: [[98, 0, .2], [392, .01, .16], [587.33, .05, .24]],
  gilding: [[98, 0, .24], [783.99, .01, .2], [1174.66, .06, .24], [1567.98, .12, .3], [2349.32, .19, .42]],
  signature: [[65.41, 0, .42], [130.81, 0, .34], [523.25, .02, .5], [783.99, .09, .5], [1046.5, .17, .62], [1567.98, .26, .6]],
  missed: [[220, 0, .16], [164.81, .11, .2], [82.41, .23, .42]],
  fail: [[311.13, 0, .2], [233.08, .13, .24], [155.56, .28, .5]],
  100: [[523.25, 0, .25], [783.99, .08, .26], [1046.5, .17, .43], [1318.51, .17, .34]],
};

const KEY = "color-memory.sound.v1";
export function readSoundEnabled() {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}
export function saveSoundEnabled(enabled: boolean) {
  try { localStorage.setItem(KEY, enabled ? "on" : "off"); } catch { /* Still works for this visit. */ }
}

export class ColorAudio {
  private context?: AudioContext;
  private output?: GainNode;
  private enabled = true;

  // Call from a trusted click so the browser allows the first sound.
  unlock() {
    try {
      if (!this.enabled) return;
      if (!this.context) {
        const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Context) return;
        this.context = new Context();
        this.output = this.context.createGain();
        this.output.connect(this.context.destination);
      }
      if (this.context.state !== "running") void this.context.resume().catch(() => {});
    } catch { /* Sound is optional; gameplay still works. */ }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.output && this.context) this.output.gain.setTargetAtTime(enabled ? 1 : 0, this.context.currentTime, .008);
    if (enabled) this.unlock();
  }

  play = (sound: Sound, offset = 0) => {
    const ctx = this.context;
    const output = this.output;
    if (!sound || !this.enabled || !ctx || !output || ctx.state !== "running" || document.hidden) return;
    const tick = sound === "tick";
    const notes: readonly Voice[] = tick ? [[640, 0, .017]] : cues[sound];
    for (const [frequency, delay, duration] of notes) {
      const time = ctx.currentTime + offset + delay + .005;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = tick ? "sine" : "triangle";
      osc.frequency.setValueAtTime(frequency, time);
      if (tick) osc.frequency.exponentialRampToValueAtTime(385, time + .012);
      amp.gain.setValueAtTime(.0001, time);
      amp.gain.exponentialRampToValueAtTime(tick ? .055 : .065, time + (tick ? .002 : .015));
      amp.gain.exponentialRampToValueAtTime(.0001, time + duration);
      osc.connect(amp).connect(output);
      osc.onended = () => { osc.disconnect(); amp.disconnect(); };
      osc.start(time);
      osc.stop(time + duration + .008);
    }
  };

  /** `delay` is in seconds. */
  playItem = (id: HandId, level = 1, delay = 0) => {
    if (this.enabled && this.context?.state === "running" && this.output && !document.hidden) playItemSound(this.context, this.output, id, level, delay);
  };

  playGlass = () => {
    if (this.enabled && this.context?.state === "running" && this.output && !document.hidden) playGlassSound(this.context, this.output);
  };

  close() {
    const ctx = this.context;
    this.context = undefined;
    this.output = undefined;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
  }
}
