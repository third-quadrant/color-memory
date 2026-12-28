import type { HandId } from "./color-room.ts";

type Tone = { at?: number; for: number; gain: number; to?: number; attack?: number; type?: OscillatorType };
type Noise = { at?: number; for: number; gain: number; to?: number; attack?: number; filter?: BiquadFilterType; q?: number };

function instruments(ctx: BaseAudioContext, destination: AudioNode, level: number, delay: number) {
  const start = ctx.currentTime + .01 + delay;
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
  return { tone, noise };
}

/** A pane struck once: the crack, then splinters falling away as dust. */
export function playGlassSound(ctx: BaseAudioContext, destination: AudioNode) {
  const { tone, noise } = instruments(ctx, destination, .75, 0);
  noise(5200, { for: .05, gain: .3, attack: .001, filter: "highpass" });
  tone(2093, { for: .16, gain: .05, to: 1760, attack: .001 });
  for (let piece = 0; piece < 12; piece++)
    tone(2600 + Math.random() * 4200, { at: .15 + piece * .022 + Math.random() * .03, for: .05 + Math.random() * .16, gain: .026 - piece * .0014, attack: .001 });
  noise(7800, { at: .16, for: .42, gain: .1, to: 3600, attack: .03, filter: "highpass" });
}

/** Each item is played from scratch: tones for light, filtered noise for paper, brush and shutter. */
export function playItemSound(ctx: BaseAudioContext, destination: AudioNode, id: HandId, level = 1, delay = 0) {
  const { tone, noise } = instruments(ctx, destination, level, delay);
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
    case "diptych": // Two panels swing open, one after the other.
      for (const [at, frequency] of [[0, 392], [.2, 587.33]] as const) {
        noise(420, { at, for: .09, gain: .3, attack: .003, filter: "lowpass" });
        tone(frequency, { at: at + .02, for: .6, gain: .06, attack: .008 });
      }
      break;
    case "critique": // Somebody mumbling a few words.
      [196, 233, 208, 165].forEach((frequency, index) =>
        tone(frequency, { at: index * .13, for: .12, gain: .11, to: frequency * (index === 3 ? .8 : 1.1), attack: .03, type: "triangle" }));
      break;
    case "signature": // A quick scratch of the pen, then the seal comes down.
      noise(3400, { for: .26, gain: .17, to: 2300, attack: .05, q: 2 });
      noise(300, { at: .36, for: .13, gain: .55, attack: .002, filter: "lowpass" });
      tone(110, { at: .36, for: .2, gain: .17, to: 62, attack: .002 });
      break;
    case "varnish": // One smooth, glossy sweep.
      noise(900, { for: .6, gain: .2, to: 3000, attack: .25, q: .7 });
      tone(1174.66, { at: .4, for: .8, gain: .045, to: 1318.5, attack: .1 });
      break;
    case "fresco": // Plaster drying and cracking.
      [0, .09, .13, .27, .31, .46].forEach((at, index) => noise(1500 + index % 3 * 800, { at, for: .035, gain: .3 - index * .025, attack: .001, q: 2.5 }));
      noise(200, { for: .2, gain: .3, attack: .01, filter: "lowpass" });
      break;
    case "aperture": // Metal blades closing in.
      for (let blade = 0; blade < 5; blade++) noise(3200 - blade * 420, { at: blade * .045, for: .04, gain: .16, attack: .002, q: 3 });
      tone(180, { at: .24, for: .22, gain: .12, to: 70, attack: .003 });
      break;
    case "pointillism": // Brush tips dabbing at random heights.
      [740, 988, 622, 1175, 831, 1397, 698].forEach((frequency, index) =>
        tone(frequency, { at: index * .07, for: .055, gain: .07, to: frequency * .8, attack: .002 }));
      break;
    case "complement": // Two notes that cannot settle.
      tone(370, { for: .8, gain: .06, attack: .04, type: "triangle" });
      tone(523.25, { at: .08, for: .72, gain: .06, attack: .04, type: "triangle" });
      break;
    case "print": // A press comes down and peels away.
      noise(260, { for: .14, gain: .5, attack: .004, filter: "lowpass" });
      noise(1100, { at: .22, for: .34, gain: .16, to: 3600, attack: .2, q: 1.2 });
      break;
    case "croquis": // Fast charcoal strokes.
      for (let stroke = 0; stroke < 6; stroke++) noise(1700 + stroke % 2 * 900, { at: stroke * .075, for: .07, gain: .24, attack: .02, q: 1.6 });
      break;
  }
}
