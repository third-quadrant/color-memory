import { ITEM_IDS, itemEffect, offerSize, rollItems } from "../src/lib/color-items.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { channelDifferencePercent, exposureMs, formatAccuracy, initialGuess, makeTarget } from "../src/lib/color-game.ts";
import { dailyDay, dailyLink, dailyPalette, dailyStreak, parseDaily, readDailyDays, saveDailyBest, saveDailyDay } from "../src/lib/color-daily.ts";
import { illusionSurround, readVariant, saveVariant } from "../src/lib/color-illusion.ts";
import { scoreDigitFrame, scoreRevealProgress } from "../src/lib/color-motion.ts";
import {
  deltaE00, distanceToAccuracy, evaluateColor, highestMilestone, interpolateColor, oklchChroma,
  renderedRgb, revealStartColor, rgbCss, rgbHex, sameRgb, toLab,
} from "../src/lib/perceptual-color.ts";
import { itemOffers, readSurvivalRecords, shownAccuracy, survivalExposureMs, survivalRounds, survivalScore, survivalThreshold, survives, writeSurvivalRecord } from "../src/lib/color-survival.ts";
import { boardId, cleanNickname, gradeRun, parseBoard, rankableDay } from "../src/lib/color-ranking.ts";
import { LEGACY_KEY, PREVIOUS_RECORD_KEY, RECORD_KEY, readGameRecords, readLegacyRecords, readPreviousRecords, readRecords, writeGameRecord, writeRecords } from "../src/lib/color-records.ts";

test("swatch HEX rounds normalized RGB to six uppercase digits without changing scoring precision", () => {
  assert.equal(rgbHex([0, .5, 1]), "#0080FF");
  assert.equal(rgbHex(renderedRgb({h:180,s:60,l:50})), "#33CCCC");
  assert.equal(rgbHex([0, 1 / 255, 15 / 255]), "#00010F");
});

test("the daily puzzle changes at Seoul midnight and keeps its version-one colors", () => {
  assert.equal(dailyDay(new Date("2026-12-20T14:59:59.999Z")), "2026-12-20");
  assert.equal(dailyDay(new Date("2026-12-20T15:00:00.000Z")), "2026-12-21");
  const day = "2026-12-20";
  assert.deepEqual(dailyPalette(day), [
    { h: 90, s: 83, l: 45 }, { h: 276, s: 36, l: 44 }, { h: 176, s: 44, l: 43 },
    { h: 295, s: 46, l: 47 }, { h: 181, s: 93, l: 52 },
  ]);
  assert.notDeepEqual(dailyPalette(day), dailyPalette("2026-12-21"));
});

test("a daily streak needs every day played on the day itself", () => {
  const streak = (days, today = "2027-01-02") => { const { count, done } = dailyStreak(days, today); return [count, done]; };
  assert.deepEqual(streak([]), [0, false]);
  assert.deepEqual(streak(["2026-12-31", "2027-01-01"]), [2, false]);
  assert.deepEqual(streak(["2026-12-31", "2027-01-01", "2027-01-02"]), [3, true]);
  assert.deepEqual(streak(["2026-12-31", "2027-01-02"]), [1, true]);
  assert.deepEqual(streak(["2026-12-31"]), [0, false]);
  assert.deepEqual(dailyStreak(["2026-12-27"], "2027-01-02").week.map(item => item.played), [true, false, false, false, false, false, false]);
  const saved = new Map(), before = globalThis.localStorage;
  globalThis.localStorage = { get length() { return saved.size; }, key: index => [...saved.keys()][index] ?? null, getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  try {
    saveDailyBest("2027-01-01", 100);
    const now = Date.parse("2027-01-03T00:20:00+09:00");
    saveDailyDay("2026-12-31", now); saveDailyBest("2026-12-31", 100);
    assert.deepEqual(readDailyDays(), ["2027-01-01"]);
    saveDailyDay("2027-01-02", now); saveDailyDay("2027-01-02", now);
    assert.deepEqual(readDailyDays(), ["2027-01-01", "2027-01-02"]);
  } finally { globalThis.localStorage = before; }
});

test("daily invitations preserve subpaths and ignore old score parameters", () => {
  const url = new URL(dailyLink("https://example.com/color-memory/?score=41235#game", "2028-02-29"));
  assert.equal(url.pathname, "/color-memory/");
  assert.equal(url.hash, "");
  assert.equal(url.searchParams.has("score"), false);
  assert.deepEqual(parseDaily(url.search), { day: "2028-02-29" });
  assert.deepEqual(parseDaily("?daily=1&day=2028-02-29&score=41235"), { day: "2028-02-29" });
  assert.equal(parseDaily("?daily=1&day=2027-02-29"), undefined);
  assert.equal(parseDaily("?daily=2&day=2028-02-29"), undefined);
});

test("monochrome targets and guesses keep the same tint while grading only Lab lightness", () => {
  const target = makeTarget("mono", undefined, () => .4);
  const guess = { ...initialGuess("mono", target), l: 65 };
  assert.ok(target.s > 0);
  assert.deepEqual(guess, { ...target, l: 65 });
  const result = evaluateColor("mono", target, { ...guess, h: 180, s: 0 });
  assert.deepEqual(result.guess, guess);
  assert.deepEqual(result.guessRgb, renderedRgb(guess));
  assert.equal(result.distance, Math.abs(toLab(renderedRgb(target))[0] - toLab(renderedRgb(guess))[0]));
});

test("round details preserve the sign of each slider difference and take the short hue arc", () => {
  assert.equal(channelDifferencePercent("h", 350, 8), 5);
  assert.equal(channelDifferencePercent("h", 8, 350), -5);
  assert.equal(channelDifferencePercent("h", 0, 180), 50);
  assert.equal(channelDifferencePercent("l", 61, 44), -17);
  assert.equal(channelDifferencePercent("s", 70, 92), 22);
  assert.equal(channelDifferencePercent("s", 50, 50), 0);
});

test("score digits scroll only on their own increment and land without leading zeros", () => {
  assert.deepEqual(scoreDigitFrame(0, 1), {current:"0", next:"1", shift:0});
  assert.equal(scoreDigitFrame(8.6, 10).current, "");
  assert.equal(scoreDigitFrame(8.6, 10).shift, 0);
  assert.ok(scoreDigitFrame(8.6, 1).shift > 0);
  assert.ok(scoreDigitFrame(9.8, 10).shift > scoreDigitFrame(9.4, 10).shift);
  assert.equal(scoreDigitFrame(9.8, 1).next, "0");
  assert.deepEqual([100,10,1].map(p => scoreDigitFrame(100,p).current), ["1","0","0"]);
  assert.ok([100,10,1].every(p => scoreDigitFrame(100,p).shift === 0));
});

// Sharma, Wu & Dalal, The CIEDE2000 Color-Difference Formula: Implementation Notes.
// https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/dataNprograms/ciede2000testdata.txt
const vectors = `50 2.6772 -79.7751 50 0 -82.7485 2.0425
50 3.1571 -77.2803 50 0 -82.7485 2.8615
50 2.8361 -74.0200 50 0 -82.7485 3.4412
50 -1.3802 -84.2814 50 0 -82.7485 1.0000
50 -1.1848 -84.8006 50 0 -82.7485 1.0000
50 -0.9009 -85.5211 50 0 -82.7485 1.0000
50 0 0 50 -1 2 2.3669
50 -1 2 50 0 0 2.3669
50 2.4900 -0.0010 50 -2.4900 0.0009 7.1792
50 2.4900 -0.0010 50 -2.4900 0.0010 7.1792
50 2.4900 -0.0010 50 -2.4900 0.0011 7.2195
50 2.4900 -0.0010 50 -2.4900 0.0012 7.2195
50 -0.0010 2.4900 50 0.0009 -2.4900 4.8045
50 -0.0010 2.4900 50 0.0010 -2.4900 4.8045
50 -0.0010 2.4900 50 0.0011 -2.4900 4.7461
50 2.5000 0 50 0 -2.5000 4.3065
50 2.5000 0 73 25 -18 27.1492
50 2.5000 0 61 -5 29 22.8977
50 2.5000 0 56 -27 -3 31.9030
50 2.5000 0 58 24 15 19.4535
50 2.5000 0 50 3.1736 0.5854 1.0000
50 2.5000 0 50 3.2972 0 1.0000
50 2.5000 0 50 1.8634 0.5757 1.0000
50 2.5000 0 50 3.2592 0.3350 1.0000
60.2574 -34.0099 36.2677 60.4626 -34.1751 39.4387 1.2644
63.0109 -31.0961 -5.8663 62.8187 -29.7946 -4.0864 1.2630
61.2901 3.7196 -5.3901 61.4292 2.2480 -4.9620 1.8731
35.0831 -44.1164 3.7933 35.0232 -40.0716 1.5901 1.8645
22.7233 20.0904 -46.6940 23.0331 14.9730 -42.5619 2.0373
36.4612 47.8580 18.3852 36.2715 50.5065 21.2231 1.4146
90.8027 -2.0831 1.4410 91.1528 -1.6435 0.0447 1.4441
90.9257 -0.5406 -0.9208 88.6381 -0.8985 -0.7239 1.5381
6.7747 -0.2908 -2.4247 5.8714 -0.0985 -2.2286 0.6377
2.0776 0.0795 -1.1350 0.9033 -0.0636 -0.5514 0.9082`;

test("the shared reveal curve rises monotonically, with steadily smaller steps and a gentle landing", () => {
  assert.equal(scoreRevealProgress(0), 0);
  assert.equal(scoreRevealProgress(1), 1);
  let previous = Infinity;
  for (let i = 1; i <= 100; i++) {
    const step = scoreRevealProgress(i / 100) - scoreRevealProgress((i - 1) / 100);
    assert.ok(step > 0 && step < previous);
    previous = step;
  }
  assert.ok(scoreRevealProgress(.5) < .75 && previous < .00015);
});

test("34 published ΔE00 pairs (4-decimal reference precision), both directions", () => {
  for (const [i, line] of vectors.split("\n").entries()) {
    const row = line.split(/\s+/).map(Number);
    for (const [a, b] of [[row.slice(0,3), row.slice(3,6)], [row.slice(3,6), row.slice(0,3)]]) {
      const actual = deltaE00(a, b);
      assert.ok(Math.abs(actual - row[6]) < .00005, `pair ${i + 1} : ${actual} vs ${row[6]}`);
    }
  }
});

test("gamma encoded sRGB → D50 Lab: black, white, half signal grey, primaries", () => {
  for (const [rgb, reference] of [
    [[0,0,0], [0,0,0]], [[1,1,1], [100,0,0]], [[.5,.5,.5], [53.38897,0,0]],
    [[1,0,0], [54.2905,80.8049,69.8909]], [[0,1,0], [87.8190,-79.27496,80.99272]],
    [[0,0,1], [29.56830,68.28736,-112.02971]],
  ]) toLab(rgb).forEach((v, i) => assert.ok(Math.abs(v - reference[i]) < .012, `${rgb}: ${v} vs ${reference[i]}`));
});

test("perfect only for identical normalized render coordinates, no RGB byte rounding", () => {
  const red = {h:0,s:100,l:50};
  const same = evaluateColor("full",red,{...red,h:360});
  assert.equal(same.distance, 0);
  assert.equal(same.accuracy, 100);
  assert.equal(same.exact, true);
  assert.ok(sameRgb(renderedRgb({h:10,s:0,l:40}),renderedRgb({h:300,s:0,l:40})));
  assert.ok(sameRgb(renderedRgb({h:10,s:24,l:100}), renderedRgb({h:230,s:97,l:100})));
  const nearWhite = {h:30,s:80,l:99.9999};
  const near = evaluateColor("full",{...nearWhite,l:100},nearWhite);
  assert.equal(formatAccuracy(near.accuracy), "100");
  assert.ok(near.accuracy < 100 && near.distance > 0 && !near.exact);
  assert.deepEqual(near.targetRgb.map(v=>Math.round(v * 255)),near.guessRgb.map(v=>Math.round(v * 255)));
  assert.notEqual(rgbCss(near.targetRgb),rgbCss(near.guessRgb));
});

test("target reveal starts at a third color, including neutral submissions and exact matches", () => {
  const target = { h: 180, s: 53, l: 50 };
  const cases = [["full", { ...target, s: 0 }], ["mono", { ...target, l: 28 }], ["saturation", { ...target, s: 0 }]];
  for (const [mode, guess] of cases) {
    for (const answer of [guess, target]) {
      const result = evaluateColor(mode, target, answer);
      const start = revealStartColor(mode, result);
      const origin = renderedRgb(start);
      const mid = interpolateColor(mode, start, result.target, .5);
      assert.ok(!sameRgb(origin, result.guessRgb) && !sameRgb(origin, result.targetRgb));
      assert.ok(!sameRgb(renderedRgb(mid), origin) && !sameRgb(renderedRgb(mid), result.targetRgb));
      assert.deepEqual(renderedRgb(interpolateColor(mode, start, result.target, 1)), result.targetRgb);
      if (mode === "mono") assert.deepEqual([mid.h, mid.s], [target.h, target.s]);
      if (mode === "saturation") assert.deepEqual([mid.h, mid.l], [target.h, target.l]);
    }
  }
});

test("mode isolation, fractional points, and one shared interpolation endpoint", () => {
  const target = {h:1,s:70,l:50};
  for (const change of [{h:15},{s:52},{l:45}]) {
    const res = evaluateColor("full",target,{...target,...change});
    assert.ok(res.distance > 0 && res.accuracy < 100 && !Number.isInteger(res.points));
    assert.equal(res.points,res.accuracy);
  }
  const mono = evaluateColor("mono",target,{h:220,s:99,l:50});
  assert.ok(mono.exact && mono.distance === 0);
  assert.ok(evaluateColor("mono",target,{...target,l:51}).distance > 0);
  const sat = evaluateColor("saturation",target,{h:280,s:70,l:80});
  assert.ok(sat.exact && sat.distance === 0);
  assert.ok(evaluateColor("saturation",target,{...target,s:71}).distance > 0);
  for (const [mode,source] of [["full",{h:359,s:30,l:40}],["mono",{h:0,s:0,l:30}],["saturation",{...target,s:30}]]) {
    const result = evaluateColor(mode,target,source);
    assert.equal(interpolateColor(mode,result.guess,result.target,0),result.guess);
    assert.equal(interpolateColor(mode,result.guess,result.target,1),result.target);
    assert.equal(rgbCss(renderedRgb(interpolateColor(mode,result.guess,result.target,1))),rgbCss(result.targetRgb));
    const mid = interpolateColor(mode,result.guess,result.target,.5);
    if (mode === "full") assert.deepEqual(mid,{h:0,s:50,l:45});
    if (mode === "mono") assert.deepEqual(mid,{h:1,s:70,l:40});
    if (mode === "saturation") assert.deepEqual(mid,{h:1,s:50,l:50});
  }
  assert.deepEqual([79,80,90,95,100].map(a=>highestMilestone(a,false)),[0,80,90,95,95]);
  assert.equal(highestMilestone(100,true),100);
  assert.deepEqual([1,2,3,4,5,6].map(exposureMs),[4000,3400,2800,2200,1600,1600]);
});

test("score curves: monotone with clear distinctions between near, mid and large differences", () => {
  for (const [mode, [near, half, far]] of Object.entries({full:[2,27,75],mono:[2,31,85],saturation:[.01,.13,.32]})) {
    let previous = 100;
    for (let i=1; i<=4000; i++) {
      const accuracy = distanceToAccuracy(mode, i * far / 4000, false);
      assert.ok(accuracy < previous && accuracy >= 0);
      previous = accuracy;
    }
    const old = d => 100 * 2 ** (-((d / half) ** 1.35));
    const score = d => distanceToAccuracy(mode,d,false);
    assert.ok(score(near) > 85 && old(near) - score(near) > 6);
    assert.ok(score(half) > 28 && score(half) < 30);
    for (const d of [near / 10, near, half, far]) assert.ok(score(d) < old(d));
    assert.ok(100 - score(near) > score(near) - score(2 * near));
    assert.ok(distanceToAccuracy(mode,far,false) < 10);
  }
  for (const [mode,target,near,mid,far] of [
    ["full",{h:220,s:60,l:50},{h:221,s:60,l:50},{h:250,s:55,l:58},{h:40,s:80,l:75}],
    ["full",{h:12,s:68,l:55},{h:13,s:68,l:55},{h:20,s:50,l:42},{h:150,s:85,l:60}],
    ["mono",{h:0,s:0,l:58},{h:0,s:0,l:57},{h:0,s:0,l:40},{h:0,s:0,l:2}],
    ["saturation",{h:280,s:80,l:50},{h:280,s:79,l:50},{h:280,s:40,l:50},{h:280,s:0,l:50}],
  ]) {
    const [a,b,c]=[near,mid,far].map(guess=>evaluateColor(mode,target,guess).accuracy);
    assert.ok(a>90 && a<99 && b<a && c<b && c<40, `${mode}: ${a}, ${b}, ${c}`);
  }
});

test("compare the two chroma metrics across the playable hue and lightness ranges", () => {
  let paths = 0, okReversals = 0, labReversals = 0;
  const bands = [0,40,80].map(from => ({from, ok:[], lab:[]}));
  for (let h=0; h<360; h+=3) for (let l=28; l<=72; l+=2) {
    paths++;
    let okBefore = 0, labBefore = 0;
    const steps = new Map([[0,[0,0]]]);
    for (let s=1; s<=100; s++) {
      const rgb = renderedRgb({h,s,l});
      const ok = oklchChroma(rgb);
      const lab = Math.hypot(...toLab(rgb).slice(1));
      if (ok<=okBefore) okReversals++;
      if (lab<=labBefore) labReversals++;
      okBefore=ok;labBefore=lab;
      if (s%10===0) steps.set(s,[ok,lab]);
    }
    for (const band of bands) {
      const a=steps.get(band.from), b=steps.get(band.from+10);
      band.ok.push(b[0]-a[0]);
      band.lab.push(b[1]-a[1]);
    }
  }
  assert.equal(paths,2760);
  assert.equal(okReversals,0);
  assert.equal(labReversals,0);
  const cv = values => {
    const mean=values.reduce((sum,v)=>sum+v,0)/values.length;
    return Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/values.length)/mean;
  };
  for(const band of bands) {
    const ok=cv(band.ok), lab=cv(band.lab);
    if(band.from>0) assert.ok(ok<lab);
    else assert.ok(Math.abs(ok-lab)<.01);
    console.log(`Chroma ${band.from}–${band.from+10}: relative spread ${ok.toFixed(3)} OKLCH vs ${lab.toFixed(3)} CIELAB across ${paths} paths`);
  }
});

test("old raw data remains byte-for-byte unchanged; persist only valid precise new records", () => {
  const legacy = '{  "full": {"points":4530,"round":5} }';
  const previous = '{ "scoring":"perceptual-v1", "modes": { "full": {"total":486.7,"completedRounds":5} } }';
  const data = new Map([[LEGACY_KEY,legacy],[PREVIOUS_RECORD_KEY,previous],[RECORD_KEY,"{corrupt"]]);
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)}});
  assert.equal(readLegacyRecords().full.points,4530);
  assert.equal(readPreviousRecords().full.total,486.7);
  assert.deepEqual(readRecords(),{});
  const entry = {total:421.6552993,completedRounds:5};
  writeRecords({full:entry});
  writeRecords({full:{total:220,completedRounds:5},mono:{total:299.3013629,completedRounds:5}});
  assert.deepEqual(readRecords(),{full:entry,mono:{total:299.3013629,completedRounds:5}});
  assert.equal(data.get(LEGACY_KEY),legacy);
  assert.equal(data.get(PREVIOUS_RECORD_KEY),previous);
  Object.defineProperty(globalThis,"localStorage",{configurable:true,get(){throw Error("blocked");}});
  assert.deepEqual(readRecords(),{});
  assert.doesNotThrow(()=>writeRecords({full:entry}));
});

test("illusion and colored monochrome records don't change the older record bucket", () => {
  const old = JSON.stringify({ scoring: "perceptual-v2", modes: { full: {total: 303, completedRounds: 5}, mono: {total: 482, completedRounds: 5} } });
  const data = new Map([[RECORD_KEY, old]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {getItem: key => data.get(key), setItem: (key, value) => data.set(key, value)} });
  assert.equal(readVariant(), "standard");
  saveVariant("illusion");
  assert.equal(readVariant(), "illusion");
  for (let round = 1; round <= 5; round++) assert.notEqual(illusionSurround(round, "memory"), illusionSurround(round, "reproduce"));
  assert.equal(readGameRecords("standard").mono, undefined);
  writeGameRecord("standard", "mono", 208);
  writeGameRecord("illusion", "mono", 349);
  writeGameRecord("illusion", "mono", 200);
  writeGameRecord("illusion", "full", 238);
  assert.equal(readGameRecords("standard").full.total, 303);
  assert.equal(readGameRecords("standard").mono.total, 208);
  assert.equal(readGameRecords("illusion").mono.total, 349);
  assert.equal(readGameRecords("illusion").full.total, 238);
  assert.equal(data.get(RECORD_KEY), old);
});

const graded = accuracy => ({ exact: false, accuracy });
test("survival judges the displayed score and climbs faster after three strong rounds", () => {
  for (let level = 1; level < 40; level++) {
    assert.ok(survivalThreshold(level + 1) >= survivalThreshold(level));
    assert.ok(survivalExposureMs(level + 1) <= survivalExposureMs(level));
  }
  assert.deepEqual([survivalThreshold(1), survivalThreshold(40), survivalExposureMs(1), survivalExposureMs(40)], [40, 95, 4000, 500]);
  assert.equal(shownAccuracy(graded(99.9)), 99);
  const [first] = survivalRounds([]);
  assert.equal(survives(graded(39.5), first), true);
  assert.equal(survives(graded(39.49), first), false);
  const levels = values => survivalRounds(values.map(graded)).map(round => round.level);
  assert.deepEqual(levels([69, 80, 80, 80]), [1, 2, 3, 4, 7]);
  assert.deepEqual(levels([70, 75, 72, 71, 60]), [1, 2, 3, 5, 7, 8]);
  assert.deepEqual(levels([95, 95, 95]), [1, 2, 3, 7]);
});

test("survival points reward reaching the same difficulty equally, and losing rounds earn nothing", () => {
  assert.deepEqual(survivalScore([80, 80, 80, 80, 50].map(graded)), { points: 80 * 6, rounds: 4 });
  // Six levels each: four quick rounds against six slow ones at a lower accuracy.
  assert.deepEqual(survivalScore([69, 69, 69, 69, 69, 69, 0].map(graded)), { points: 69 * 6, rounds: 6 });
});

test("survival keeps the best points in its own bucket", () => {
  const data = new Map([[RECORD_KEY, "untouched"], ["color-memory.records.survival.v1", '{"standard":{"full":12}}']]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value)} });
  assert.deepEqual(readSurvivalRecords(), { standard: {}, illusion: {} });
  writeSurvivalRecord("standard", "full", { points: 700, rounds: 7 });
  writeSurvivalRecord("standard", "full", { points: 650, rounds: 9 });
  writeSurvivalRecord("illusion", "mono", { points: 400, rounds: 4 });
  assert.deepEqual(readSurvivalRecords(), { standard: { full: { points: 700, rounds: 7 } }, illusion: { mono: { points: 400, rounds: 4 } } });
  assert.equal(data.get(RECORD_KEY), "untouched");
});

test("ranking regrades submitted colors and rejects edited or unfinished runs", () => {
  const target = { h: 200, s: 60, l: 50 }, miss = { h: 20, s: 0, l: 100 };
  const board = { kind: "survival", mode: "full", variant: "standard" };
  const hit = { target, guess: target };
  assert.deepEqual(gradeRun(board, [hit, hit, { target, guess: miss }]), { points: 200, rounds: 2 });
  assert.equal(gradeRun(board, [hit, hit]), undefined);
  assert.equal(gradeRun(board, [{ target, guess: miss }, hit]), undefined);
  assert.equal(gradeRun(board, [{ target: { ...target, l: 99 }, guess: target }, { target, guess: miss }]), undefined);
  const daily = { kind: "daily", day: "2026-12-24" };
  const moves = dailyPalette(daily.day).map(color => ({ target: color, guess: color }));
  assert.deepEqual(gradeRun(daily, moves), { points: 500, rounds: 5 });
  assert.equal(gradeRun(daily, [...moves.slice(1), moves[0]]), undefined);
  assert.equal(rankableDay("2026-12-23", Date.parse("2026-12-23T15:59:00Z")), true);
  assert.equal(rankableDay("2026-12-23", Date.parse("2026-12-23T16:01:00Z")), false);
  assert.equal(cleanNickname("  김  민지 "), "김 민지");
  for (const name of ["김", "가나다라마바사아자차카", "<b>", "민지\u200b", 3]) assert.equal(cleanNickname(name), undefined);
});

test("items change only the rounds they were used in", () => {
  const withItem = (accuracy, ...items) => ({ exact: false, accuracy, items });
  assert.deepEqual(survivalScore([90, 90].map(graded).concat(withItem(90, "gilding"), withItem(10, "overpaint"), withItem(99, "blank"), graded(5))), { points: 90 * 4, rounds: 3 });
  assert.deepEqual(survivalScore([withItem(20, "gilding")]), { points: 0, rounds: 0 });
  const rounds = survivalRounds([graded(95), graded(95), graded(95), withItem(0, "blank"), graded(95)]);
  assert.deepEqual(rounds.map(round => round.step), [1, 1, 1, 4, 1, 4]);
  assert.equal(survivalRounds([withItem(90, "exposure")])[1].exposureMs, survivalExposureMs(2) * 2);
  assert.deepEqual([79, 80, 89, 90, 100].map(score => offerSize(score)), [0, 1, 1, 2, 2]);
});

test("item rolls and hints stay honest in every mode", () => {
  const seen = new Set();
  for (let index = 0; index < 3000; index++) {
    const [a, b] = rollItems("full");
    assert.notEqual(a, b);
    seen.add(a);
    assert.ok(!rollItems("mono").includes("sample") && !rollItems("saturation").includes("sample"));
    const target = { h: index % 360, s: index % 101, l: (index * 7) % 101 };
    const range = itemEffect("outline", { mode: "full", target, guess: target, accuracy: 0, rolls: [Math.random(), Math.random()] });
    assert.ok(range.from >= 0 && range.from <= target[range.channel] && target[range.channel] <= range.to && range.to <= (range.channel === "h" ? 359 : 100));
  }
  assert.equal(seen.size, ITEM_IDS.length);
  const base = { target: { h: 350, s: 20, l: 50 }, guess: { h: 10, s: 60, l: 50 }, accuracy: 0, rolls: [0, 0] };
  assert.deepEqual(itemEffect("vanishing", { mode: "full", ...base }).directions, { h: 1, s: -1, l: 0 });
  assert.equal(itemEffect("outline", { mode: "mono", ...base }).channel, "l");
  assert.equal(itemEffect("outline", { mode: "saturation", ...base }).channel, "s");
});

test("item runs are ranked apart and need items that were earned", () => {
  const target = { h: 200, s: 60, l: 50 }, hit = { target, guess: target }, miss = { target, guess: { h: 20, s: 0, l: 100 } };
  const plain = { kind: "survival", mode: "full", variant: "standard" }, items = { ...plain, items: true };
  assert.deepEqual(gradeRun(items, [hit, { ...hit, item: "gilding" }, miss]), { points: 300, rounds: 2 });
  assert.deepEqual(gradeRun(items, [hit, { ...miss, item: "overpaint" }, miss]), { points: 100, rounds: 1 });
  assert.equal(gradeRun(plain, [hit, { ...hit, item: "gilding" }, miss]), undefined);
  assert.equal(gradeRun(items, [{ ...hit, item: "gilding" }, miss]), undefined);
  assert.ok(gradeRun(items, [hit, hit, { ...miss, item: "overpaint" }, { ...miss, item: "blank" }, miss]));
  assert.equal(gradeRun(items, [hit, hit, { ...miss, item: "overpaint" }, { ...miss, item: "blank" }, { ...miss, item: "blank" }, miss]), undefined);
  assert.equal(gradeRun(items, [hit, { ...hit, item: "nope" }, miss]), undefined);
  assert.equal(gradeRun({ ...items, mode: "mono" }, [hit, { ...hit, item: "sample" }, miss]), undefined);
  assert.equal(boardId(parseBoard("survival:full:standard:items")), "survival:full:standard:items");
  assert.equal(boardId(parseBoard("survival:full:standard")), "survival:full:standard");
  assert.equal(parseBoard("survival:full:standard:other"), undefined);
});

test("item records never touch plain survival records", () => {
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) } });
  writeSurvivalRecord("standard", "full", { points: 900, rounds: 5 }, true);
  assert.deepEqual(readSurvivalRecords(), { standard: {}, illusion: {} });
  assert.equal(readSurvivalRecords(true).standard.full.points, 900);
});

test("full color pays an item once 200 points build up without one", () => {
  const offers = (mode, scores) => itemOffers(mode, scores.map(score => typeof score === "number" ? graded(score) : { exact: false, ...score }));
  assert.deepEqual(offers("full", [65, 65, 65, 65]), [0, 0, 0, 1]);
  assert.deepEqual(offers("full", [66, 67, 67, 66]), [0, 0, 1, 0]);
  assert.deepEqual(offers("mono", [66, 67, 67, 66]), [0, 0, 0, 0]);
  assert.deepEqual(offers("full", [66, 80, 67, 67, 67]), [0, 1, 0, 0, 1]);
  assert.deepEqual(offers("full", [75, 95, 75, 75, 75]), [0, 2, 0, 1, 0]);
  assert.deepEqual(offers("full", [66, 67, { accuracy: 99, items: ["blank"] }, 67]), [0, 0, 0, 1]);
  assert.deepEqual(offers("full", [66, 67, 67, 10]), [0, 0, 1, 0]);
});

test("bots land near their level, get worse under attack and repeat for the same seed", async () => {
  const { BOT_LEVEL_IDS, botGuess, seededRandom } = await import("../src/lib/color-bot.ts");
  const { makeTarget, MODES } = await import("../src/lib/color-game.ts");
  const { evaluateColor } = await import("../src/lib/perceptual-color.ts");
  const turn = { round: 1, attacks: [], exposed: false, hints: 0, illusion: false };
  for (const { id: mode } of MODES) {
    const average = (level, extra = {}) => {
      let sum = 0;
      for (let index = 0; index < 200; index++) {
        const random = seededRandom(`${mode}:${index}`);
        const target = makeTarget(mode, undefined, random);
        const guess = botGuess(level, { ...turn, mode, target, ...extra }, random);
        for (const channel of ["h", "s", "l"]) assert.ok(Number.isInteger(guess[channel]) && guess[channel] >= 0 && guess[channel] <= (channel === "h" ? 360 : 100));
        sum += evaluateColor(mode, target, guess).accuracy;
      }
      return sum / 200;
    };
    const [easy, normal, expert] = BOT_LEVEL_IDS.map(level => average(level));
    console.log(mode, Math.round(easy), Math.round(normal), Math.round(expert));
    assert.ok(easy + 8 < normal && normal + 8 < expert && expert < 97);
    assert.ok(average("normal", { attacks: ["croquis", "aperture"] }) + 8 < normal);
  }
  const target = { h: 200, s: 60, l: 45 };
  const once = () => botGuess("normal", { ...turn, mode: "full", target }, seededRandom("same"));
  assert.deepEqual(once(), once());
});

test("several items in one round add up, and only as many as were earned", () => {
  const items = parseBoard("survival:full:standard:items");
  const target = { h: 200, s: 60, l: 50 };
  const hit = { target, guess: target }, miss = { target, guess: { h: 20, s: 60, l: 50 } };
  assert.deepEqual(gradeRun(items, [hit, hit, { ...hit, items: ["gilding", "exposure"] }, miss]), { points: 400, rounds: 3 });
  assert.equal(gradeRun(items, [hit, { ...hit, items: ["gilding", "exposure", "study"] }, miss]), undefined);
  assert.equal(gradeRun(items, [hit, hit, { ...hit, items: ["gilding", "gilding"] }, miss]), undefined);
  assert.deepEqual(gradeRun(items, [hit, { ...hit, item: "gilding" }, miss]), gradeRun(items, [hit, { ...hit, items: ["gilding"] }, miss]));
});

test("a second hint of the same kind opens another value, and stops when none is left", async () => {
  const { canUseItem } = await import("../src/lib/color-items.ts");
  const base = { mode: "full", target: { h: 200, s: 60, l: 50 }, guess: { h: 0, s: 50, l: 50 }, accuracy: 10, rolls: [.9, .5] };
  const used = [];
  for (let count = 0; count < 3; count++) { assert.ok(canUseItem("sample", "full", used)); used.push(itemEffect("sample", { ...base, used })); }
  assert.equal(new Set(used.map(effect => effect.channel)).size, 3);
  assert.equal(canUseItem("sample", "full", used), false);
  assert.equal(canUseItem("outline", "full", used), false);
  assert.ok(canUseItem("study", "full", [{ id: "study", accuracy: 3 }]));
  assert.equal(canUseItem("gilding", "full", [{ id: "gilding" }]), false);
});

test("critique follows distance along the slider, and is wrong by one step at most", () => {
  const base = { mode: "full", accuracy: 0 };
  const advice = (target, guess, rolls = [.25, 0]) => itemEffect("critique", { ...base, target, guess, rolls }).advice;
  const target = { h: 200, s: 50, l: 50 };
  // .25, .868 and .486 are all above the share that is wrong.
  assert.deepEqual(advice(target, { h: 192, s: 47, l: 53 }), { h: 0, s: 0, l: 0 });
  assert.deepEqual(advice(target, { h: 180, s: 60, l: 40 }), { h: 1, s: -1, l: 1 });
  assert.deepEqual(advice(target, { h: 130, s: 75, l: 30 }), { h: 2, s: -2, l: 2 });
  assert.deepEqual(advice(target, { h: 10, s: 90, l: 10 }), { h: 3, s: -3, l: 3 });
  assert.equal(advice({ ...target, h: 358 }, { ...target, h: 3 }).h, 0);
  let wrong = 0;
  for (let index = 0; index < 6000; index++) {
    const guess = { h: index * 7 % 360, s: index * 3 % 101, l: index % 101 };
    const honest = advice(target, guess), heard = advice(target, guess, [Math.random(), Math.random()]);
    for (const channel of ["h", "s", "l"]) {
      if (heard[channel] !== honest[channel]) wrong++;
      assert.equal(Math.abs(heard[channel] - honest[channel]) <= 1, true);
      assert.ok(heard[channel] * honest[channel] >= 0);
    }
  }
  assert.ok(Math.abs(wrong / 18000 - .2) < .02, String(wrong / 18000));
});

test("a signature pays triple from 90 and nothing below it, and never shares a round", async () => {
  const { roomPoints } = await import("../src/lib/color-room.ts");
  const { roundPoints, survives } = await import("../src/lib/color-survival.ts");
  assert.deepEqual([[90, ["signature"]], [89, ["signature"]], [89, ["gilding"]], [50, []]].map(([shown, items]) => roomPoints(shown, items)), [270, 0, 134, 50]);
  const { canUseItem } = await import("../src/lib/color-items.ts");
  const { botItems } = await import("../src/lib/color-bot.ts");
  assert.ok(canUseItem("signature", "full", []));
  assert.equal(canUseItem("signature", "full", [{ id: "exposure" }]), false);
  assert.equal(canUseItem("study", "full", [{ id: "signature" }]), false);
  for (let index = 0; index < 300; index++) {
    for (const [level, odds] of [["easy", .25], ["normal", .15], ["expert", .5]]) {
      const roll = index / 300;
      const items = botItems(level, ["study", "signature", "gilding"], () => roll);
      assert.equal(items.includes("signature"), roll < odds);
      assert.ok(!items.includes("signature") || items.length === 1);
    }
  }
  const board = { kind: "survival", mode: "full", variant: "standard", items: true };
  const target = { h: 200, s: 60, l: 50 }, hit = { target, guess: target }, miss = { target, guess: { h: 20, s: 95, l: 0 } };
  assert.ok(gradeRun(board, [hit, hit, { ...hit, items: ["signature"] }, miss]));
  assert.equal(gradeRun(board, [hit, hit, { ...hit, items: ["study", "signature"] }, miss]), undefined);
  const round = { level: 1, step: 2, threshold: 40, exposureMs: 1 };
  const signed = accuracy => ({ exact: false, accuracy, items: ["signature"] });
  assert.equal(roundPoints(signed(95), round), 570);
  assert.equal(roundPoints(signed(60), round), 0);
  assert.equal(survives(signed(60), round), true);
});

test("the closer of two colors counts", async () => {
  const { closerColor } = await import("../src/lib/perceptual-color.ts");
  const target = { h: 200, s: 60, l: 50 }, near = { h: 205, s: 60, l: 50 }, far = { h: 20, s: 60, l: 50 };
  assert.equal(closerColor("full", target, far, near).color, near);
  assert.equal(closerColor("full", target, near, far).color, near);
  assert.equal(closerColor("full", target, far).rest, undefined);
});

test("nothing limits how many items are held, only how many were earned", async () => {
  const { earnedCounts } = await import("../src/lib/color-room.ts");
  assert.deepEqual(earnedCounts([94, 95, 60]), [1, 2, 1]);
  const board = { kind: "survival", mode: "full", variant: "standard", items: true };
  const target = { h: 200, s: 60, l: 50 }, hit = { target, guess: target }, miss = { target, guess: { h: 20, s: 95, l: 0 } };
  const saved = (rounds, count) => gradeRun(board, [...Array(rounds).fill(hit), { ...hit, items: Array(count).fill("study") }, miss]);
  assert.ok(saved(2, 2));
  assert.equal(saved(2, 3), undefined);
  assert.ok(saved(10, 10));
  assert.equal(saved(10, 11), undefined);
});

test("a hand is sorted by kind, hindrances first, centered and inside the screen", async () => {
  const { layoutHand, sortHand } = await import("../src/lib/item-cards.ts");
  assert.deepEqual(sortHand(["study", "print", "varnish", "outline", "aperture", "study"]), ["aperture", "print", "outline", "study", "study", "varnish"]);
  for (const count of [1, 2, 3, 7, 12, 60]) for (const width of [320, 900]) {
    const ids = sortHand(Array.from({ length: count }, (_, index) => ["outline", "study", "print", "gilding", "critique"][index % 5]));
    const xs = layoutHand(ids, width, 100).map(card => card.x);
    assert.equal(xs.length, count);
    assert.ok(Math.abs(xs[0] + xs.at(-1)) < .01);
    assert.ok(xs.at(-1) - xs[0] + 100 <= width);
    assert.ok(xs.every((x, index) => !index || x >= xs[index - 1]));
  }
});

test("nicknames with swearing or sexual words are refused, and ordinary ones are not", async () => {
  const { isBlockedName } = await import("../worker/name-filter.ts");
  const { BOT_NAMES } = await import("../src/lib/color-bot.ts");
  const blocked = ["까만내자지", "시바줴줴이야", "섹ㅅ", "색ㅅ", "까만색흙두", "시발", "씨이발", "시1발", "시 발", "시_발", "ㅅㅣㅂㅏㄹ", "ㅅㅂ", "ㅆㅂ놈", "ㅄ", "시x발", "시ㅤ발", "씨8", "병신", "병1신", "개새끼", "좆같네", "섹스", "섹1스", "보지", "보1지", "ㅂㅗㅈㅣ", "지랄", "fuck", "FuCk", "fuuuck", "sh1t", "s e x", "ｆｕｃｋ", "tlqkf", "ssibal", "니애미", "오빠안에싸줘", "안에 싸 줘", "빨아줘", "개자식", "등신", "빨갱이", "염병", "싯팔", "시8놈", "a$$hole", "펠라치오진심녀", "Bo지", "딸딸딸딸딸딸딸딸딸딸", "bo G", "시bar", "Ja지", "rotoRl", "wkwl", "tprtm", "쥬지", "느그엄마", "ㅤㅤ"];
  const allowed = ["3사분면", "3사분면22", "3사분며언", "서은율", "스포이드", "영성따잇", "영성따잇실패", "점검", "김밥싸줘", "딸딸기", "dkagh", "qkqhwl", "love", "애널리스트", "color지기", "gksmf", "슈발리에", "야스오", "김G", "다음부턴", "환자지", "보지만", "웨섹스", "버팔로", "꺼져", "미친색감", "김하늘", "이준서", "안에싸인", "시발점", "시바견", "시바이누", "다시바다", "처음부터", "마음부자", "흑두루미", "흑두부", "색소폰", "색연필", "색끼리", "십색", "섹션", "인섹트", "잠자지마", "안보지", "바보지", "여자지", "새끼고양이", "에미넴", "미니미", "페도라", "질병신고", "김민지", "박시반", "신지현", "Essex", "peacock", "Dickens", "shiitake", "class", "Niger", "analog", "rotor", "2018년생", ...BOT_NAMES];
  assert.deepEqual(blocked.filter(name => !isBlockedName(name)), []);
  assert.deepEqual(allowed.filter(isBlockedName), []);
});
