import type { ItemId } from "./color-items.ts";

type Tone = { at?: number; for: number; gain: number; to?: number; attack?: number; type?: OscillatorType };
type Noise = { at?: number; for: number; gain: number; to?: number; attack?: number; filter?: BiquadFilterType; q?: number };

/** Each item is played from scratch: tones for light, filtered noise for paper, brush and shutter. */
export function playItemSound(ctx: BaseAudioContext, destination: AudioNode, id: ItemId, level = 1) {
  const start = ctx.currentTime + .01;
  const output = ctx.createGain();
  output.gain.value = level;
  output.connect(destination);

  const envelope = (at: number, length: number, gain: number, attack: number) => {
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + attack);
    amp.gain.exponentialRampToValueAtTime(.0001, at + length);
    amp.connect(output);
    return amp;
  };
  const tone = (frequency: number, { at = 0, for: length, gain, to, attack = .006, type = "sine" }: Tone) => {
    const time = start + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, time);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, time + length * .7);
    osc.connect(envelope(time, length, gain, attack));
    osc.start(time);
    osc.stop(time + length + .01);
  };
  const noise = (frequency: number, { at = 0, for: length, gain, to, attack = .006, filter = "bandpass", q = .8 }: Noise) => {
    const time = start + at;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const tint = ctx.createBiquadFilter();
    tint.type = filter;
    tint.Q.value = q;
    tint.frequency.setValueAtTime(frequency, time);
    if (to) tint.frequency.exponentialRampToValueAtTime(to, time + length);
    source.connect(tint).connect(envelope(time, length, gain, attack));
    source.start(time);
  };

  switch (id) {
    case "outline": // A pencil drawn round in short strokes.
      [[0, .12], [.15, .09], [.27, .15], [.46, .2]].forEach(([at, length], index) =>
        noise(3000 + index * 260, { at, for: length!, gain: .3, to: 4300 - index * 200, attack: length! * .45, q: 1.4 }));
      break;
    case "afterimage": // Swells backwards and stops dead.
      for (const frequency of [440, 659.25, 880]) tone(frequency, { for: .66, gain: 30 / frequency, attack: .63 });
      break;
    case "study": // Two light taps on paper.
      for (const [at, gain] of [[0, .2], [.15, .13]] as const) {
        noise(950, { at, for: .07, gain, attack: .002, filter: "lowpass" });
        tone(210, { at, for: .09, gain: gain * .55, to: 130, attack: .002 });
      }
      break;
    case "sample": // One clear glass note.
      tone(1567.98, { for: 1.15, gain: .075, attack: .003 });
      tone(1567.98 * 2.76, { for: .5, gain: .02, attack: .002 });
      break;
    case "blank": // A low breath, then nothing.
      noise(520, { for: .75, gain: .62, to: 150, attack: .28, filter: "lowpass", q: .5 });
      break;
    case "vanishing": // Two notes slide into one.
      tone(293.66, { for: .85, gain: .07, to: 440, attack: .05 });
      tone(659.25, { for: .85, gain: .05, to: 440, attack: .05 });
      break;
    case "overpaint": // A dry, wide brush.
      noise(1500, { for: .62, gain: .32, to: 480, attack: .1, q: .6 });
      for (let hair = 0; hair < 6; hair++) noise(2600 - hair * 190, { at: .05 + hair * .075, for: .07, gain: .13, attack: .02, q: 3 });
      break;
    case "gilding": // Thin metal trembling.
      [2637, 3520, 2960, 4186, 3322, 4699, 3951, 5274].forEach((frequency, index) =>
        tone(frequency, { at: index * .055, for: .32, gain: .042 - index * .003, attack: .003 }));
      break;
    case "exposure": // Shutter opens, lingers, closes.
      noise(2400, { for: .035, gain: .24, attack: .001 });
      noise(700, { at: .04, for: .5, gain: .05, to: 330, attack: .1, filter: "lowpass" });
      noise(1700, { at: .54, for: .05, gain: .2, attack: .001 });
      tone(150, { at: .54, for: .1, gain: .1, to: 85, attack: .002 });
      break;
  }
}
