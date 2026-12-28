import assert from "node:assert/strict";
import { test } from "node:test";
import { AWARD_COUNT, FAMILIES, HUES, applyGame, emptyProgress, hueOf, parseGame, passwordProblem, cleanLogin, tierStanding } from "../src/lib/color-awards.ts";
import { dailyPalette } from "../src/lib/color-daily.ts";
import { shownAccuracy, survivalRounds } from "../src/lib/color-survival.ts";
import { evaluateColor } from "../src/lib/perceptual-color.ts";

const shownAt = (mode, target, guess) => shownAccuracy(evaluateColor(mode, target, guess));
/** A round in monochrome that shows exactly this accuracy, or the closest there is. */
const cache = new Map();
function round(shown, h = 0, extra = {}) {
  const key = `${shown}:${h}`;
  if (!cache.has(key)) {
    let best;
    for (let s = 35; s <= 75 && best?.gap !== 0; s += 2) for (let l = 12; l <= 88 && best?.gap !== 0; l++) for (let g = 0; g <= 100; g++) {
      const target = { h, s, l }, guess = { h, s, l: g }, gap = Math.abs(shownAt("mono", target, guess) - shown);
      if (!best || gap < best.gap) best = { target, guess, gap };
      if (!gap) break;
    }
    assert.equal(best.gap, 0, `${shown}`);
    cache.set(key, { target: best.target, guess: best.guess });
  }
  return { ...cache.get(key), ...extra };
}
let next = 0;
const game = (moves, more = {}) => ({ id: `game-${++next}-test`, at: 1000 + next, kind: "rounds", mode: "mono", variant: "standard", moves, ...more });
// Rounds repeated to fill a tally would also win the award for equal rounds in a row.
const won = progress => Object.keys(progress.awards).filter(id => id !== "special:edition").sort();

test("every hue belongs to exactly one color", () => {
  for (let h = 0; h < 360; h++) assert.equal(HUES.filter(({ from, to }) => from > to ? h >= from || h < to : h >= from && h < to).length, 1);
  assert.deepEqual([344, 345, 0, 14, 15, 44, 45, 74, 75, 164, 165, 224, 225, 264, 265].map(hueOf),
    ["violet", "vermilion", "vermilion", "vermilion", "ochre", "ochre", "cadmium", "cadmium", "viridian", "viridian", "cerulean", "cerulean", "ultramarine", "ultramarine", "violet"]);
  assert.equal(AWARD_COUNT, 77);
  assert.equal(new Set(FAMILIES.flatMap(family => family.tiers.map(tier => tier.award))).size, 77);
});

test("a color award needs both enough rounds and the average", () => {
  const nine = applyGame(emptyProgress(), game(Array.from({ length: 9 }, () => round(80))));
  assert.deepEqual(won(nine), []);
  assert.deepEqual(won(applyGame(nine, game([round(80)]))), ["hue:vermilion:1"]);
  assert.deepEqual(won(applyGame(nine, game([round(79)]))), []);
  assert.deepEqual(won(applyGame(nine, game([round(80, 20)]))), [], "another color does not count");
});

test("old rounds stop mattering, and an award once won stays", () => {
  let progress = applyGame(emptyProgress(), game(Array.from({ length: 30 }, () => round(40))));
  progress = applyGame(progress, game(Array.from({ length: 10 }, () => round(85))));
  assert.deepEqual(won(progress), ["hue:vermilion:1"]);
  progress = applyGame(progress, game(Array.from({ length: 5 }, () => round(85))));
  assert.deepEqual(won(progress), ["hue:vermilion:1", "hue:vermilion:2"]);
  progress = applyGame(progress, game(Array.from({ length: 20 }, () => round(20))));
  assert.deepEqual(won(progress), ["hue:vermilion:1", "hue:vermilion:2"]);
  assert.equal(progress.hues.vermilion.recent.length, 20);
  assert.equal(progress.hues.vermilion.count, 65);
});

test("item awards count uses; the last tier also looks at the average", () => {
  const using = (item, shown, times) => game(Array.from({ length: times }, () => round(shown, 0, { items: [item] })), { kind: "room" });
  let progress = applyGame(emptyProgress(), using("outline", 60, 9));
  assert.ok(!progress.awards["item:outline:1"]);
  progress = applyGame(progress, using("outline", 60, 71));
  assert.ok(progress.awards["item:outline:2"] && !progress.awards["item:outline:3"]);
  progress = applyGame(progress, using("outline", 85, 19));
  assert.ok(!progress.awards["item:outline:3"]);
  assert.ok(applyGame(progress, using("outline", 85, 1)).awards["item:outline:3"]);
  assert.equal(applyGame(emptyProgress(), using("signature", 89, 3)).items.signature, undefined);
  assert.ok(applyGame(emptyProgress(), using("signature", 90, 3)).awards["item:signature:1"]);
});

test("overpaint counts only when it saved the run, and a skipped round is no color", () => {
  const run = (shown, items) => game([round(shown, 0, { items })], { kind: "survival", items: true });
  assert.equal(applyGame(emptyProgress(), run(39, ["overpaint"])).items.overpaint.count, 1);
  assert.equal(applyGame(emptyProgress(), run(40, ["overpaint"])).items.overpaint, undefined);
  const skipped = applyGame(emptyProgress(), run(100, ["blank"]));
  assert.equal(skipped.items.blank.count, 1);
  assert.deepEqual([skipped.hues.vermilion, skipped.best.primary], [undefined, undefined]);
});

test("special awards", () => {
  const has = (moves, id, more) => `special:${id}` in applyGame(emptyProgress(), game(moves, more)).awards;
  assert.ok(has([round(100)], "primary") && !has([round(96)], "primary"));
  assert.ok(has([95, 96, 95].map(shown => round(shown)), "series") && !has([95, 94, 96, 95].map(shown => round(shown)), "series"));
  assert.ok(has([50, 50, 50].map(shown => round(shown)), "edition") && !has([50, 50, 60, 50].map(shown => round(shown)), "edition"));
  assert.ok(has([round(90, 0, { hits: 2 })], "scatter", { kind: "room" }) && !has([round(89, 0, { hits: 2 })], "scatter", { kind: "room" }));
  assert.ok(has([round(90)], "comeback", { kind: "room", comeback: true }));
  const survive = moves => moves.every((_, index) => {
    const results = moves.map(({ target, guess }) => evaluateColor("mono", target, guess));
    return shownAccuracy(results[index]) >= survivalRounds(results)[index].threshold;
  });
  const bare = [60, 65, 61, 65, 60, 65, 69, 69, 75, 77].map(shown => round(shown));
  assert.ok(survive(bare));
  assert.ok(has(bare, "bare", { kind: "survival" }) && !has(bare.slice(0, 9), "bare", { kind: "survival" }) && !has(bare, "bare", { kind: "survival", items: true }));
  assert.ok(!has([round(40)], "hair", { kind: "survival" }), "a cut below 60 is too easy");
  assert.ok(has([60, 65, 61, 65, 60, 60].map(shown => round(shown)), "hair", { kind: "survival" }));
  const colors = [0, 20, 50, 90, 180];
  assert.ok(has(colors.map(h => round(85, h)), "spectrum", { kind: "survival" }) && !has(colors.map(h => round(h ? 85 : 84, h)), "spectrum", { kind: "survival" }));
  assert.ok(!has(Array.from({ length: 19 }, () => round(90)), "illusion", { variant: "illusion" }) && has(Array.from({ length: 20 }, () => round(90)), "illusion", { variant: "illusion" }));
  assert.ok(has([{ target: { h: 10, s: 60, l: 50 }, guess: { h: 190, s: 60, l: 50 } }], "negative", { mode: "full" }));
});

test("the week needs seven days in a row, each finished on its day", () => {
  const play = (progress, day, late = 0) => {
    const at = Date.parse(`${day}T12:00:00+09:00`) + late;
    const parsed = parseGame({ id: "daily-test", at, kind: "daily", mode: "full", variant: "standard", day, moves: dailyPalette(day).map(target => ({ target, guess: target })) }, at);
    return applyGame(progress, parsed);
  };
  const days = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
  const six = days.slice(0, 6).reduce((progress, day) => play(progress, day), emptyProgress());
  assert.equal(six.best.week, 6);
  assert.ok("special:week" in play(six, days[6]).awards);
  assert.ok(!("special:week" in play(six, days[6], 2 * 86_400_000).awards));
  assert.ok(!("special:week" in play(six, "2027-01-04").awards));
});

test("all seven colors at gloss make the rainbow", () => {
  let progress = emptyProgress();
  for (const { from } of HUES) {
    assert.ok(!("special:rainbow" in progress.awards));
    progress = applyGame(progress, game(Array.from({ length: 20 }, () => round(90, from))));
  }
  assert.ok("special:rainbow" in progress.awards);
  assert.ok(FAMILIES.filter(family => family.kind === "hue").every(family => tierStanding(family, family.tiers[2], progress).met));
});

test("games that could not have been played are refused", () => {
  const five = Array.from({ length: 5 }, () => round(80));
  assert.ok(parseGame(game(five)));
  assert.equal(parseGame(game(five.slice(1))), undefined);
  assert.equal(parseGame(game(five, { id: "x" })), undefined);
  assert.equal(parseGame(game([round(30, 0, { items: ["outline"] })], { kind: "survival", items: true })), undefined, "an item nobody earned");
  assert.equal(parseGame(game([round(80), round(80)], { kind: "survival" })), undefined, "a run that never ended");
  assert.ok(parseGame(game([round(80), round(20)], { kind: "survival" })));
  assert.equal(parseGame(game(dailyPalette("2026-12-27").map(target => ({ target, guess: target })), { kind: "daily", mode: "full", day: "2026-12-28" })), undefined);
  assert.equal(parseGame(null), undefined);
});

test("ids and passwords", () => {
  assert.equal(cleanLogin(" Color_9 "), "color_9");
  for (const login of ["abc", "9abc", "한글이름", "a b c d", "a".repeat(21)]) assert.equal(cleanLogin(login), undefined);
  for (const password of ["short7!", "password1", "12345678", "aaaaaaaa", "minsu_99!", undefined]) assert.ok(passwordProblem(password, "minsu"), String(password));
  assert.equal(passwordProblem("노을빛 바다 산책", "minsu"), undefined);
  assert.equal(passwordProblem("blue-Harbor-7", "minsu"), undefined);
});
