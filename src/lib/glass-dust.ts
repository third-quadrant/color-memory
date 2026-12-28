import type { ItemId } from "./color-items.ts";
import { CARD_LOOKS } from "./item-cards.ts";

type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };
type Mote = { from: Point; via: Point; near: Point; to: Point; start: number; flight: number; size: number; seed: number; slot: number; /** Its place beside the shape: most grains keep close, a few stray. */ stray: Point; glint: number };
type Recipe = {
  to: (mote: { slot: number; seed: number }, index: number) => Point;
  /** Where a mote goes after it has landed. `u` runs from 0 to 1. */
  then?: { from: number; for: number; at: (mote: Mote, u: number) => Point };
  draw?: (ctx: CanvasRenderingContext2D, ms: number) => void;
  count?: number; gold?: boolean; fog?: boolean; /** How far, in pixels, stray grains drift from the shape. */ spread?: number;
  end: number;
};

const CRACK_MS = 170, WAVE_MS = 190;
/** When the shape a card's dust takes is there to be read, counted from the press. */
export const FORM_MS: Record<ItemId, number> = {
  outline: 740, afterimage: 680, study: 900, sample: 760, blank: 760, vanishing: 1240, overpaint: 1500, gilding: 760, exposure: 760, diptych: 1000, critique: 1340, signature: 760,
};
const FULL = Math.PI * 2;
const HUES = 36, LIGHTS = 6;
/** Thousands of grains a frame: ready-made colors spare the browser from reading a new one for each. */
const shades = (hue: (step: number) => number, strength: number, dim: number, bright: number) => Array.from({ length: HUES * LIGHTS }, (_, index) =>
  `hsl(${hue(Math.floor(index / LIGHTS) / HUES)} ${strength}% ${dim + (bright - dim) * (index % LIGHTS) / (LIGHTS - 1)}%)`);
const GLASS = shades(step => step * 360, 85, 70, 95), GOLD = shades(step => 34 + step * 16, 88, 48, 88), FOG = shades(() => 220, 4, 40, 78);

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const span = (ms: number, from: number, length: number) => clamp((ms - from) / length);
const middle = ({ left, top, width, height }: Box): Point => ({ x: left + width / 2, y: top + height / 2 });
const grow = ({ left, top, width, height }: Box, by: number): Box => ({ left: left - by, top: top - by, width: width + by * 2, height: height + by * 2 });
/** A second chance number for a grain, free of its seed: tied to one alone, grains line up into threads. */
const loose = (slot: number) => slot * .618034 % 1;
const inside = ({ left, top, width, height }: Box): Point => ({ x: left + Math.random() * width, y: top + Math.random() * height });

/** A point on the way round a box, starting at the top left. */
function around({ left, top, width, height }: Box, share: number): Point {
  let at = (((share % 1) + 1) % 1) * 2 * (width + height);
  if (at < width) return { x: left + at, y: top };
  if ((at -= width) < height) return { x: left + width, y: top + at };
  if ((at -= height) < width) return { x: left + width - at, y: top + height };
  return { x: left, y: top + height - (at - width) };
}

function bezier({ from, via, near, to }: Mote, t: number): Point {
  const r = 1 - t, a = r * r * r, b = 3 * r * r * t, c = 3 * r * t * t, d = t * t * t;
  return { x: a * from.x + b * via.x + c * near.x + d * to.x, y: a * from.y + b * via.y + c * near.y + d * to.y };
}

/** Lines running out from where the glass was struck, and a few that join them up. */
function crackLines({ x, y }: Point, box: Box) {
  const reach = Math.hypot(box.width, box.height), rays = 11;
  const lines: Point[][] = Array.from({ length: rays }, (_, index) => {
    const angle = (index + Math.random() * .7) / rays * FULL;
    const line = [{ x, y }];
    for (let step = 1; step <= 6; step++) {
      const far = reach * (step / 6) ** 1.25, bend = angle + (Math.random() - .5) * .3;
      line.push({ x: x + Math.cos(bend) * far, y: y + Math.sin(bend) * far });
    }
    return line;
  });
  const joints = [1, 2, 3].flatMap(ring => lines.slice(0, rays).map((line, index) => Math.random() < .62 ? [line[ring]!, lines[(index + 1) % rays]![ring]!] : []));
  return [...lines, ...joints.filter(line => line.length)];
}

function recipeFor(id: ItemId, app: HTMLElement, use: number, cover: (ms: number) => void): Recipe {
  const { innerWidth: w, innerHeight: h } = window;
  const boxOf = (selector: string): Box | undefined => app.querySelector(selector)?.getBoundingClientRect();
  const nowhere = { left: w / 2 - 40, top: h * .3, width: 80, height: 40 };
  const sample = boxOf(".cm-stage-frame .cm-sample") ?? nowhere;
  const swatch = boxOf(".cm-stage-frame :is(.cm-swatch, .cm-diptych)") ?? sample;
  const mark = `.cm-mark[data-use="${use}"]`;
  switch (id) {
    case "outline": {
      const film = boxOf(mark) ?? nowhere;
      return { to: () => inside(film), end: 960 };
    }
    case "afterimage":
      return { to: () => inside(swatch), count: 1.5, fog: true, end: 940 };
    case "study": {
      const at = middle(swatch);
      return {
        to: ({ seed }) => ({ x: at.x + Math.cos(seed * FULL) * swatch.width * .05, y: at.y + Math.sin(seed * FULL) * swatch.height * .1 }), end: 900,
        then: { from: 800, for: 240, at: ({ to, slot }, u) => ({ x: mix(to.x, at.x + (to.x - at.x) * (3 + loose(slot) * 10), u), y: mix(to.y, at.y + (to.y - at.y) * (2 + loose(slot) * 5), u) }) },
        draw(ctx, ms) {
          const force = ms < 790 ? 0 : ms < 835 ? span(ms, 790, 45) : (1 - span(ms, 835, 400)) ** 2;
          if (!force) return;
          ctx.fillStyle = `rgb(255 255 255 / ${force * .97})`;
          ctx.fillRect(swatch.left, swatch.top, swatch.width, swatch.height);
          const glow = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, swatch.width * .62);
          glow.addColorStop(0, `rgb(255 255 255 / ${force * .55})`);
          glow.addColorStop(1, "rgb(255 255 255 / 0)");
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, w, h);
        },
      };
    }
    case "critique": {
      const from = 660, length = 720, beam = Math.min(120, swatch.width * .16);
      const at = (u: number) => swatch.left + smooth(u) * swatch.width;
      return {
        to: () => ({ x: swatch.left + (Math.random() - .5) * 7, y: swatch.top - 8 + Math.random() * (swatch.height + 16) }), count: .7, end: from + length + 60,
        then: { from, for: length, at: ({ to, seed }, u) => ({ x: at(u) - seed * seed * beam * 1.2, y: to.y }) },
        draw(ctx, ms) {
          const u = span(ms, from, length), force = Math.min(span(ms, 600, 120), 1 - span(ms, from + length - 90, 150));
          if (force <= 0) return;
          const x = at(u), light = ctx.createLinearGradient(x - beam, 0, x + 5, 0);
          [["#9cc9ff", 0], ["#d3aaff", .3], ["#a5ffdc", .55], ["#ffffff", .92]].forEach(([color, stop]) => light.addColorStop(stop as number, `${color}${Math.round(force * (stop as number) ** 2 * 200).toString(16).padStart(2, "0")}`));
          light.addColorStop(1, "#ffffff00");
          ctx.save();
          ctx.beginPath();
          ctx.rect(swatch.left, swatch.top, swatch.width, swatch.height);
          ctx.clip();
          ctx.fillStyle = light;
          ctx.fillRect(x - beam, swatch.top, beam + 5, swatch.height);
          ctx.restore();
        },
      };
    }
    case "sample": {
      const at = middle(boxOf(mark) ?? nowhere);
      return {
        to: ({ seed }) => ({ x: at.x + (seed - .5) * 3, y: at.y + (Math.random() - .5) * 26 }), spread: 64, end: 860,
        draw(ctx, ms) {
          const u = span(ms, 740, 420);
          if (!u || u === 1) return;
          ctx.strokeStyle = `rgb(255 255 255 / ${(1 - u) ** 1.5})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(at.x, at.y, 5 + 34 * (1 - (1 - u) ** 3), 0, FULL);
          ctx.stroke();
        },
      };
    }
    case "vanishing": {
      const ways = [...app.querySelectorAll<HTMLElement>(".cm-range-wrap")].map(wrap => {
        const { left, top, width, height } = wrap.getBoundingClientRect();
        const arrow = wrap.querySelector(".cm-mark--arrow")?.getBoundingClientRect();
        return { track: { left: left - 3, top: top + height / 2 - 13, width: width + 6, height: 26 }, arrow: arrow ? middle(arrow) : { x: left, y: top } };
      });
      if (!ways.length) return { to: () => inside(nowhere), end: 900 };
      const way = (slot: number) => ways[slot % ways.length]!;
      return {
        to: ({ slot, seed }) => around(way(slot).track, -seed * seed * .2), end: 1300,
        then: { from: 720, for: 560, at: ({ slot, seed }, u) => {
          const { track, arrow } = way(slot), lap = smooth(u / .76), ring = around(track, lap - seed * seed * .2), pull = smooth((u - .7) / .3);
          return { x: mix(ring.x, arrow.x, pull), y: mix(ring.y, arrow.y, pull) };
        } },
        draw(ctx, ms) {
          const u = span(ms, 720, 420);
          if (!u || ms > 1240) return;
          ctx.strokeStyle = `rgb(215 235 255 / ${.5 * (1 - span(ms, 1080, 160))})`;
          ctx.lineWidth = 1;
          for (const { track } of ways) {
            ctx.beginPath();
            for (let step = 0; step <= 240; step++) { const { x, y } = around(track, step / 240 * smooth(u) * .999); ctx[step ? "lineTo" : "moveTo"](x, y); }
            ctx.stroke();
          }
        },
      };
    }
    case "gilding":
      {
      // The dots gather where the line starts and pull it round the color. In step with gd-trace.
      const line = grow(sample, 8);
      return {
        to: ({ seed }) => { const { x, y } = around(line, 0); return { x: x + (seed - .5) * 14, y: y + (Math.random() - .5) * 14 }; }, gold: true, end: 1420,
        then: { from: 680, for: 700, at: ({ seed }, u) => {
          const { x, y } = around(line, Math.max(0, smooth(u) * .999 - seed ** 3 * .16));
          return { x, y };
        } },
      };
    }
    case "exposure": {
      const goal = middle(boxOf(".cm-stage-aside .rb-open") ?? boxOf(".cm-round-number") ?? { left: w - 60, top: 40, width: 10, height: 10 });
      return { to: () => ({ x: goal.x + (Math.random() - .5) * 8, y: goal.y + (Math.random() - .5) * 5 }), spread: 70, end: 800 };
    }
    case "signature": {
      const name = boxOf(".cm-sign-name") ?? nowhere, halo = grow(sample, 10);
      return {
        to: ({ slot, seed }) => slot % 3 ? around(halo, seed) : { x: name.left + (seed - .5) * 6, y: name.top + name.height * .55 }, end: 1400,
        then: { from: 740, for: 640, at: ({ slot, seed, to }, u) => slot % 3 ? to : ({
          x: name.left + u * name.width - seed * seed * name.height, y: name.top + name.height * (.55 + .22 * Math.sin(u * 19)) + seed * seed * (loose(slot) - .5) * name.height * .8,
        }) },
      };
    }
    case "diptych": {
      const x = swatch.left + swatch.width / 2, top = swatch.top - 12, length = swatch.height + 18;
      const head = (ms: number) => top + length * span(ms, 740, 250) ** 1.7;
      return {
        to: ({ seed }) => ({ x: x + (seed - .5) * 8, y: top - seed * 22 }), spread: 44, end: 1080,
        then: { from: 740, for: 250, at: ({ to, seed }, u) => ({ x: x + (to.x - x) * (1 - u * .4), y: mix(top, top + length, u ** 1.7) - seed * seed * 70 * (1 - u) }) },
        draw(ctx, ms) {
          if (ms < 740 || ms > 1160) return;
          ctx.strokeStyle = `rgb(255 255 255 / ${1 - span(ms, 1000, 160)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, head(ms));
          ctx.stroke();
        },
      };
    }
    case "blank": {
      let covered = false;
      return {
        to: ({ seed }) => ({ x: -6 - seed * 14, y: Math.random() * h }), end: 1160,
        then: { from: 700, for: 400, at: ({ to, seed }, u) => ({ x: mix(to.x, w + 20, smooth(u)) + seed * 26, y: to.y }) },
        draw(_, ms) { if (!covered && ms >= 1110) { covered = true; cover(ms); } },
      };
    }
    case "overpaint": {
      const from = 720, length = 760, stroke = brushStroke(w, h);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const paint = canvas.getContext("2d")!;
      return {
        to: ({ seed }) => stroke.at(0, seed - .5), end: 1540,
        then: { from, for: length, at: ({ seed, slot }, u) => stroke.at(Math.max(0, stroke.reached(u) - loose(slot) ** 2 * .06), (seed - .5) * 1.2) },
        draw(ctx, ms) {
          const next = stroke.reached(span(ms, from, length));
          stroke.paint(paint, next);
          const left = 1 - smooth(span(ms, 1580, 560));
          if (!next || !left) return;
          ctx.save();
          ctx.globalAlpha = left * .94;
          ctx.globalCompositeOperation = "source-over";
          ctx.drawImage(canvas, 0, 0, w, h);
          ctx.restore();
        },
      };
    }
  }
}

// An S as a hand puts it down: a hooked start, a small upper bowl, a wide lower one and a flick away.
const HAND = [[.84, .2], [.87, .12], [.76, .035], [.55, .01], [.33, .07], [.22, .2], [.31, .335], [.52, .44], [.72, .56], [.79, .71], [.66, .87], [.4, .965], [.12, .93], [-.05, .81], [-.09, .7]] as const;
const STEPS = 300;
/** One stroke of a wide, half-dry brush. No two come out alike. `off` runs across the brush from -.5 to .5. */
function brushStroke(w: number, h: number) {
  const tall = h * .84, wide = Math.min(w * .8, tall * 1.05), lean = wide * .1;
  const knots = HAND.map(([x, y]) => ({
    x: w / 2 + (x - .42 + (Math.random() - .5) * .05) * wide + (.5 - y) * lean, y: h * .08 + (y + (Math.random() - .5) * .035) * tall,
  }));
  const curve = (t: number): Point => {
    const at = Math.min(knots.length - 2, Math.floor(t)), u = t - at;
    const [a, b, c, d] = [knots[Math.max(0, at - 1)]!, knots[at]!, knots[at + 1]!, knots[Math.min(knots.length - 1, at + 2)]!];
    const along = (key: "x" | "y") => .5 * (2 * b[key] + (c[key] - a[key]) * u + (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * u * u + (3 * b[key] - a[key] - 3 * c[key] + d[key]) * u ** 3);
    return { x: along("x"), y: along("y") };
  };
  // Evenly spaced along the line, so width and speed can be decided by place.
  const rough = Array.from({ length: 900 }, (_, index) => curve(index / 899 * (knots.length - 1)));
  const lengths = [0];
  rough.slice(1).forEach((point, index) => lengths.push(lengths[index]! + Math.hypot(point.x - rough[index]!.x, point.y - rough[index]!.y)));
  const whole = lengths.at(-1)!;
  let near = 0;
  const spine = Array.from({ length: STEPS + 1 }, (_, index) => {
    while (near < rough.length - 2 && lengths[near + 1]! < whole * index / STEPS) near++;
    const share = clamp((whole * index / STEPS - lengths[near]!) / (lengths[near + 1]! - lengths[near]! || 1));
    return { x: mix(rough[near]!.x, rough[near + 1]!.x, share), y: mix(rough[near]!.y, rough[near + 1]!.y, share) };
  });
  const thick = clamp(Math.min(w, h) * .2, 74, 170), sway = Math.random() * 6;
  const times = [0];
  let turned = Math.PI * .8;
  const across = spine.map((_, index) => {
    const s = index / STEPS, a = spine[Math.max(0, index - 3)]!, b = spine[Math.min(STEPS, index + 3)]!;
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    // The brush follows the hand a little late, and is held at a slant: broad down the bowls, thin over the tops.
    const bend = Math.atan2(Math.sin(heading - turned), Math.cos(heading - turned));
    turned += bend * .16;
    const slant = Math.abs(Math.sin(heading - Math.PI * .78));
    const press = smooth(s / .07) * .55 + .45, lift = 1 - smooth((s - .8) / .2) * .72;
    const width = thick * (.5 + .55 * slant) * press * lift * (1 + .07 * Math.sin(s * 17 + sway) + .04 * Math.sin(s * 41 + sway * 2));
    // Quick through the straight, careful round the bends, gone at the end.
    if (index) times.push(times[index - 1]! + (.55 + Math.min(1.5, Math.abs(bend) * 1.5)) * (1 - .55 * smooth((s - .72) / .28)) * (1 + .8 * (1 - smooth(s / .1))));
    return { x: -Math.sin(turned) * width, y: Math.cos(turned) * width };
  });
  const at = (s: number, off: number): Point => {
    const place = clamp(s) * STEPS, index = Math.min(STEPS - 1, Math.floor(place)), share = place - index;
    const p = spine[index]!, q = spine[index + 1]!, a = across[index]!, b = across[index + 1]!;
    return { x: mix(p.x + a.x * off, q.x + b.x * off, share), y: mix(p.y + a.y * off, q.y + b.y * off, share) };
  };
  const hairs = Array.from({ length: 170 }, (_, index) => {
    const off = index / 169 - .5 + (Math.random() - .5) * .02;
    return {
      off, ink: .3 + Math.random() * .6, thick: .7 + Math.random() ** 2.2 * 6, wave: Math.random() * 6, beat: 9 + Math.random() * 26,
      wet: .5 + Math.random() * .75, begins: Math.random() ** 2 * .035, ends: 1 - Math.random() ** 2 * .2 - Math.abs(off) * .08, hue: (Math.random() - .5) * 46 + index * .3, light: 58 + Math.random() ** 1.6 * 32,
    };
  });
  let step = 0;
  return {
    at,
    reached(u: number) {
      const goal = clamp(u) * times[STEPS]!;
      let low = 0, high = STEPS;
      while (high - low > 1) { const half = (low + high) >> 1; if (times[half]! <= goal) low = half; else high = half; }
      return u >= 1 ? 1 : (low + clamp((goal - times[low]!) / (times[high]! - times[low]! || 1))) / STEPS;
    },
    paint(ctx: CanvasRenderingContext2D, to: number) {
      const goal = Math.floor(to * STEPS);
      // Each hair is one unbroken line per piece: short ones would show a seam across the whole brush.
      for (; step < goal; step = Math.min(goal, step + 12)) {
        const end = Math.min(goal, step + 12), s = (step + end) / 2 / STEPS;
        for (const { off, ink, thick: line, wave, beat, wet, begins, ends, hue, light } of hairs) {
          if (s < begins || s > ends) continue;
          // Runs dry in streaks as the paint is used up.
          const load = wet - s * .62 + .24 * Math.sin(s * beat + wave);
          if (load <= 0) continue;
          ctx.strokeStyle = `hsl(${(350 + hue + s * 290) % 360} 82% ${light}% / ${ink * Math.min(1, load * 3)})`;
          ctx.lineWidth = line * Math.min(1, .5 + load);
          ctx.beginPath();
          for (let mark = step; mark <= end; mark++) {
            const place = mark / STEPS, { x, y } = at(place, off * (1 + .025 * Math.sin(place * beat * .7 + wave)));
            ctx[mark === step ? "moveTo" : "lineTo"](x, y);
          }
          ctx.stroke();
        }
      }
    },
  };
}

/** When nothing of the effect is left on the screen. */
const LIFE_MS: Record<ItemId, number> = {
  outline: 1120, afterimage: 1100, study: 1260, sample: 1180, blank: 2040, vanishing: 1460, overpaint: 2160, gilding: 1600, exposure: 960, diptych: 1240, critique: 1600, signature: 1560,
};

/**
 * The raised card cracks, falls to dust, and the dust becomes whatever the item does. Call it in
 * the click that spends the card, before the screen changes. `onCover` is for a blank: the moment
 * its pane hides everything and the round can be swapped underneath.
 */
export function shatterCard(app: HTMLElement, id: ItemId, use: number, onCover?: () => void) {
  const { innerWidth: w, innerHeight: h } = window;
  const card = app.querySelector<HTMLElement>('.gc[data-place="raised"]');
  const layer = document.createElement("div");
  layer.className = "gd-layer";
  layer.ariaHidden = "true";
  const box: Box = card?.getBoundingClientRect() ?? { left: w / 2 - 82, top: h - 330, width: 164, height: 228 };
  const pane = card?.cloneNode(true) as HTMLElement | undefined;
  if (pane && card) {
    pane.querySelector("button")?.remove();
    pane.removeAttribute("data-place");
    Object.assign(pane.style, { inset: `${box.top}px auto auto ${box.left}px`, inlineSize: `${box.width}px`, blockSize: `${box.height}px`, margin: "0", transform: "none" });
    layer.append(pane);
  }
  const canvas = document.createElement("canvas");
  const sharp = Math.min(window.devicePixelRatio || 1, Math.max(1, Math.sqrt(6e6 / (w * h))));
  canvas.width = Math.round(w * sharp);
  canvas.height = Math.round(h * sharp);
  layer.append(canvas);
  app.append(layer);
  app.dataset.cast = id;
  const ctx = canvas.getContext("2d")!;

  const hit = { x: box.left + box.width * mix(.32, .68, Math.random()), y: box.top + box.height * mix(.3, .6, Math.random()) };
  const cracks = crackLines(hit, box);
  const reach = Math.max(...[0, 1].flatMap(x => [0, 1].map(y => Math.hypot(box.left + box.width * x - hit.x, box.top + box.height * y - hit.y))));
  const tints = CARD_LOOKS[id].tints;

  let motes: Mote[] = [], recipe: Recipe | undefined;
  const scatter = (made: Recipe) => {
    motes = Array.from({ length: Math.round((w < 620 ? 5200 : 9000) * (made.count ?? 1)) }, (_, index) => {
      const seed = Math.random(), from = inside(box), to = made.to({ slot: index, seed }, index);
      const away = Math.atan2(from.y - hit.y, from.x - hit.x) + (Math.random() - .5) * .9, push = 30 + Math.random() * 120;
      const side = (index % 2 ? 1 : -1) * (40 + Math.random() * 110), far = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const turn = Math.random() * FULL, spread = made.spread ?? 30, stray = Math.sqrt(Math.random()) * spread * .12 + Math.random() ** 3 * spread;
      return {
        from, to, seed, slot: index,
        via: { x: from.x + Math.cos(away) * push, y: from.y + Math.sin(away) * push - 30 },
        near: { x: mix(from.x, to.x, .72) - (to.y - from.y) / far * side, y: mix(from.y, to.y, .72) + (to.x - from.x) / far * side },
        start: CRACK_MS + Math.hypot(from.x - hit.x, from.y - hit.y) / reach * WAVE_MS + Math.random() * 30,
        flight: 330 + Math.random() * 150,
        // In whole pixels of the screen, so that every grain stays a crisp speck.
        size: Math.max(1, Math.round(sharp * (Math.random() < .07 ? 1.5 : .8))),
        stray: { x: Math.cos(turn) * stray, y: Math.sin(turn) * stray }, glint: Math.random() ** 1.6,
      };
    });
  };

  const drawMote = (mote: Mote, ms: number, made: Recipe) => {
    const age = (ms - mote.start) / mote.flight;
    if (age <= 0) return;
    // Hangs in the air for a moment, then is drawn in.
    const t = age >= 1 ? 1 : age < .5 ? 2 * age * age : 1 - (2 - 2 * age) ** 2.4 / 2;
    const next = made.then, moving = next && ms > next.from;
    const { x, y } = moving ? next.at(mote, span(ms, next.from, next.for)) : bezier(mote, clamp(t));
    const fade = 1 - span(ms, made.end - 40 - mote.seed * 120, 160);
    if (fade <= 0) return;
    const { stray, glint, size, slot } = mote, settled = smooth(age), sway = Math.sin(ms * .007 + slot) * (1 + 5 * (1 - settled));
    const light = clamp(glint * .75 + .3 * Math.sin(ms * .021 + slot * 2.4));
    const hue = made.gold ? glint : ((mote.seed * 90 + x * .35 + ms * .16) % 360 + 360) % 360 / 360;
    const shade = Math.min(HUES - 1, Math.floor(hue * HUES)) * LIGHTS + Math.round(light * (LIGHTS - 1));
    ctx.globalAlpha = fade * mix(.35, 1, light);
    ctx.fillStyle = made.fog && age > .6 ? FOG[shade]! : made.gold ? GOLD[shade]! : slot % 5 ? GLASS[shade]! : tints[slot % 2]!;
    ctx.fillRect(Math.round((x + stray.x * settled + sway) * sharp), Math.round((y + stray.y * settled + sway * .6) * sharp), size, size);
  };

  const drawCracks = (ms: number) => {
    const grown = span(ms, 0, CRACK_MS - 25) ** .7, left = 1 - span(ms, CRACK_MS, WAVE_MS);
    if (!left) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.left, box.top, box.width, box.height, 17);
    ctx.clip();
    ctx.globalAlpha = left;
    for (const [color, width, shift] of [["#0009", 2, 1], ["#ffffffe6", 1.1, 0]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      for (const line of cracks) {
        ctx.beginPath();
        for (const [index, point] of line.entries()) {
          if (index && Math.hypot(point.x - hit.x, point.y - hit.y) > grown * reach * 1.6) break;
          ctx[index ? "lineTo" : "moveTo"](point.x + shift, point.y + shift);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
    const flash = 1 - span(ms, 0, 130);
    if (!flash) return;
    const glow = ctx.createRadialGradient(hit.x, hit.y, 0, hit.x, hit.y, 90);
    glow.addColorStop(0, `rgb(255 255 255 / ${flash * .9})`);
    glow.addColorStop(1, "rgb(255 255 255 / 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(hit.x - 90, hit.y - 90, 180, 180);
  };

  let sweeping = false, covering = false;
  const cover = () => {
    if (covering) return;
    covering = true;
    onCover?.();
  };
  const sweep = () => {
    sweeping = true;
    const glass = document.createElement("div");
    glass.className = "gd-pane";
    layer.prepend(glass);
    glass.animate([
      { transform: "translateX(-104%)", easing: "cubic-bezier(.45,.05,.4,1)" }, { offset: .3, transform: "none" }, { offset: .66, transform: "none", easing: "cubic-bezier(.6,0,.6,1)" }, { transform: "translateX(104%)" },
    ], { duration: 1330, fill: "both" });
  };

  const began = performance.now(), ends = LIFE_MS[id];
  let frame = 0, before = 0, late = 0;
  // Moving on lets what is left of the dust fade with the screen it belongs to.
  const skip = (event: Event) => {
    if (id === "blank" && !covering) return;
    if (event instanceof KeyboardEvent ? event.key !== "Enter" || event.repeat : !(event.target as Element).closest?.("[data-moves-on]")) return;
    stopListening();
    layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" }).onfinish = finish;
  };
  const stopListening = () => { for (const type of ["click", "keydown"]) document.removeEventListener(type, skip, true); };
  const finish = () => {
    stopListening();
    cancelAnimationFrame(frame);
    clearTimeout(deadline);
    if (id === "blank") cover();
    layer.remove();
    if (!app.querySelector(".gd-layer")) delete app.dataset.cast;
  };
  // A hidden tab draws no frames, and the round must still move on.
  const deadline = setTimeout(finish, ends + 400);
  for (const type of ["click", "keydown"]) document.addEventListener(type, skip, true);
  const tick = () => {
    const ms = performance.now() - began;
    if (ms >= ends) { finish(); return; }
    // The screen has caught up with the spent item by now, so the places to go can be measured.
    if (!recipe && ms >= CRACK_MS - 40) scatter(recipe = recipeFor(id, app, use, cover));
    if (id === "blank" && !sweeping && ms >= 710) sweep();
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);
    drawCracks(ms);
    if (pane) {
      const hole = span(ms, CRACK_MS, WAVE_MS) * (reach + 30);
      if (hole > reach) pane.style.visibility = "hidden";
      else if (hole) pane.style.mask = `radial-gradient(circle at ${hit.x - box.left}px ${hit.y - box.top}px, transparent ${hole}px, #000 ${hole + 22}px)`;
    }
    if (recipe) {
      if (!recipe.fog) ctx.globalCompositeOperation = "lighter";
      recipe.draw?.(ctx, ms);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      // A device that cannot keep up gets thinner dust, not a slower one.
      if (ms - before > 30 && ++late > 3 && motes.length > 2000) { motes.length = Math.round(motes.length * .7); late = 0; }
      before = ms;
      for (const mote of motes) drawMote(mote, ms, recipe);
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}
