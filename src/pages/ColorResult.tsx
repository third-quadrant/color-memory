import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ColorAudio } from "../lib/color-audio";
import { ItemIcon } from "./ColorItems";
import { Multiplier } from "./ScoreBoost";
import ColorDetails, { ColorGauges } from "./ColorDetails";
import { ROUND_COUNT, TIMING, formatAccuracy, formatPoints, type ModeId } from "../lib/color-game";
import { illusionSurround } from "../lib/color-illusion";
import { ITEMS, signatureMissed, type ItemId } from "../lib/color-items";
import { roundPoints, scoreSteps, scoringBar, shownAccuracy, survivalRounds, survives, usedIn, type SurvivalRound } from "../lib/color-survival";
import { RUSH_MS, jolt, playTimeline, scoreDigitFrame, scoreRevealProgress } from "../lib/color-motion";
import { highestMilestone, interpolateColor, renderedRgb, revealStartColor, rgbCss, rgbHex, swatchCodeInk, type evaluateColor, type RGB } from "../lib/perceptual-color";

export type Result = ReturnType<typeof evaluateColor> & { items?: readonly ItemId[]; rest?: ReturnType<typeof evaluateColor> };

export const Swatch = memo(function Swatch({ rgb, kind }: { rgb: RGB; kind: "target" | "guess" }) {
  return <div className="cm-swatch" data-swatch={kind} role="img" aria-label={kind === "target" ? "목표색" : "내 색"} style={{ backgroundColor: rgbCss(rgb) }} />;
});

export function LiveScore({ title, points, hits }: { title: string; points: number; /** Goes up each time a multiplier lands. */ hits?: number }) {
  return <div className="cm-mast-title"><span className="cm-mast-name">{title}</span><span className="cm-live-score" key={hits} data-hit={hits || undefined} data-live-score>{formatPoints(points)}점</span></div>;
}

type Frame = { score: number; comparison: number; stage: "count" | "settle" | "complete"; points: number; hits: number; skipped?: boolean };
const FIRST_FRAME: Frame = { score: 0, comparison: 0, stage: "count", points: 0, hits: 0 };

// The accuracy gets a moment to itself, then each multiplier lands and rolls the points up.
const FIRST_HIT_MS = 520;
const HIT_MS = { round: 600, gilding: 860, signature: 900 } as const;
const ROLL_MS = 440;

function ScoreReel({ value, place }: { value: number; place: number }) {
  const { current, next, shift } = scoreDigitFrame(value, place);
  return <span className="cm-score-slot">
    <span className="cm-score-track" style={{ transform: `translateY(${-100 * shift}%)` }}>
      <span>{current}</span><span>{next}</span>
    </span>
  </span>;
}

function ColorCode({ name, rgb }: { name: string; rgb: RGB }) {
  return <div className="cm-color-code" style={{ color: swatchCodeInk(rgb) }}><span>{name}</span><code>{rgbHex(rgb)}</code></div>;
}

function ComparedSwatch({ rgb, kind, children }: { rgb: RGB; kind: "target" | "guess"; children?: ReactNode }) {
  return <div className="cm-target-sample"><Swatch rgb={rgb} kind={kind} />{children}</div>;
}

function BackgroundPlates({ result, round }: { result: Result; round: number }) {
  const backgrounds = [
    { phase: "memory", label: "기억할 때" },
    { phase: "reproduce", label: "맞출 때" },
  ] as const;
  const colors = [
    { label: "목표색", rgb: result.targetRgb },
    { label: "내가 고른 색", rgb: result.guessRgb },
  ];
  return (
    <div className="cm-background-grid">
        {backgrounds.map(({ phase, label }) => (
          <div key={phase}>
            <p className="cm-background-label">{label}</p>
            <div className="cm-background-plate" data-background-phase={phase} style={{ backgroundColor: illusionSurround(round, phase) }}>
              {colors.map(({ label: colorLabel, rgb }) => (
                <div key={colorLabel} className="cm-background-chip" style={{ backgroundColor: rgbCss(rgb), color: swatchCodeInk(rgb) }}>{colorLabel}</div>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

function BackgroundComparison({ result, round }: { result: Result; round: number }) {
  return (
    <details className="cm-color-details cm-background-details">
      <summary>배경 비교<span aria-hidden="true" /></summary>
      <p>같은 색을 두 배경에 나란히 놓았어요.</p>
      <BackgroundPlates result={result} round={round} />
    </details>
  );
}

export function RoundRecaps({ results, mode, illusion, survival }: { results: readonly Result[]; mode: ModeId; illusion: boolean; survival: boolean }) {
  const rounds = survival ? survivalRounds(results) : undefined;
  return (
    <section className="cm-round-recaps" aria-labelledby="round-recaps-title">
      <h2 id="round-recaps-title">라운드별 결과</h2>
      {results.map((result, index) => (
        <details className="cm-round-recap" key={index}>
          <summary>
            <span className="cm-round-recap-name">{index + 1}라운드{result.items?.map((id, position) => <span className="cm-round-recap-item" key={position}><ItemIcon id={id} />{ITEMS[id].name}</span>)}</span>
            <span className="cm-round-recap-score">{usedIn(result, "blank") ? "건너뜀" : rounds ? `${shownAccuracy(result)} · ${rounds[index]!.threshold}점 컷 · +${formatPoints(roundPoints(result, rounds[index]!))}점` : `${formatPoints(result.points)}점`}</span>
            <i aria-hidden="true" />
          </summary>
          <div className="cm-round-recap-body">
            <div className="cm-comparison">
              <ComparedSwatch kind="target" rgb={result.targetRgb}><ColorCode name="목표색" rgb={result.targetRgb} /></ComparedSwatch>
              <ComparedSwatch kind="guess" rgb={result.guessRgb}><ColorCode name="내가 고른 색" rgb={result.guessRgb} /></ComparedSwatch>
            </div>
            <ColorGauges target={result.target} guess={result.guess} mode={mode} heading="h3" />
            {illusion && <section className="cm-round-recap-background"><h3>배경 비교</h3><BackgroundPlates result={result} round={index + 1} /></section>}
          </div>
        </details>
      ))}
    </section>
  );
}

export default function ColorResult({ title, earned, result, mode, round, illusion, survival, reduced, audio, soundControl, blocked, nextInfo, onComplete, onContinue }: {
  title: string; earned: number; result: Result; mode: ModeId; round: number; illusion: boolean; survival?: SurvivalRound; reduced: boolean; audio: ColorAudio; soundControl: ReactNode; blocked?: boolean; nextInfo?: ReactNode;
  onComplete: () => void; onContinue: () => void;
}) {
  const [frame, setFrame] = useState(FIRST_FRAME);
  const settled = useRef(false);
  const announced = useRef(false);
  const hurry = useRef<(ms: number) => void>(undefined);
  const origin = useMemo(() => revealStartColor(mode, result), [mode, result]);
  const { score, stage, skipped, comparison, hits } = frame;
  const final = shownAccuracy(result);
  const tier = highestMilestone(final, result.exact);
  const failed = !!survival && !survives(result, survival);
  // Taken once: the round is worked out again on every render of the page.
  const [payout] = useState(() => {
    if (!survival) return;
    let at = TIMING.countMs + FIRST_HIT_MS;
    const steps = scoreSteps(result, survival).map(step => {
      const start = at;
      at += HIT_MS[step.kind];
      return { ...step, at: start };
    });
    return { steps, bar: scoringBar(survival, result.items), total: roundPoints(result, survival), end: at };
  });
  const samples = useRef<HTMLDivElement>(null), sum = useRef<HTMLParagraphElement>(null);
  const quiet = reduced || !!skipped;
  useLayoutEffect(() => {
    const step = payout?.steps[hits - 1];
    if (!step || quiet) return;
    const force = step.kind === "round" ? Math.min(1, .35 + step.factor * .1) : step.factor ? 1.5 : .8;
    jolt(samples.current, force);
    sum.current?.animate([{ transform: "scale(1)" }, { offset: .22, transform: `scale(${1 + force * .28})` }, { transform: "scale(1)" }], { duration: 520, easing: "cubic-bezier(.2,.7,.3,1)" });
  }, [hits, payout, quiet]);

  useLayoutEffect(() => {
    if (settled.current) return;
    const steps = payout?.steps ?? [];
    const duration = steps.length ? payout!.end : TIMING.countMs + TIMING.settleMs;
    let lastScore = 0, lastHits = 0, lastRoll = 0;
    let wasHidden = document.hidden;
    const markHidden = () => { if (document.hidden) wasHidden = true; };

    function announce(delay = 0) {
      if (announced.current) return;
      announced.current = true;
      audio.play(failed ? "fail" : tier, delay);
    }

    function finish(skip = false) {
      if (settled.current) return;
      settled.current = true;
      announce();
      setFrame({ score: final, comparison: 1, stage: "complete", points: payout?.total ?? 0, hits: steps.length, skipped: skip });
      onComplete();
    }
    function update(progress: number) {
      const elapsed = progress * duration;
      const locked = elapsed >= TIMING.countMs;
      const comparison = scoreRevealProgress(elapsed / TIMING.countMs);
      const score = locked ? final : Math.floor(final * comparison);
      const ticks = score - lastScore;
      // Usually one new point per frame; keep skipped display frames audible too.
      // Don't replay a backlog when the browser resumes a suspended timeline.
      let chimeDelay = 0;
      if (ticks > 0 && !wasHidden && !document.hidden) {
        const spacing = Math.min(.013, .045 / ticks);
        for (let step = 0; step < ticks; step++) audio.play("tick", step * spacing);
        chimeDelay = (ticks - 1) * spacing + .025;
      }
      if (locked) announce(chimeDelay);
      lastScore = score;
      wasHidden = document.hidden;
      if (progress === 1) { finish(); return; }
      let points = !payout || score < payout.bar || (locked && !payout.total) ? 0 : score;
      let hits = 0;
      for (const step of steps) {
        if (elapsed < step.at) break;
        hits++;
        const share = Math.min(1, (elapsed - step.at) / ROLL_MS);
        points = Math.round(points + (step.points - points) * (1 - (1 - share) ** 3));
        if (share < 1 && elapsed - lastRoll > 42) { lastRoll = elapsed; audio.play("tick"); }
      }
      if (hits > lastHits) { const step = steps[hits - 1]!; audio.play(step.factor ? step.kind : "missed"); }
      lastHits = hits;
      const next: Frame = { score, comparison, stage: locked ? "settle" : "count", points, hits };
      setFrame(prev => prev.score === next.score && prev.points === next.points && prev.hits === next.hits && prev.stage === next.stage && prev.comparison === next.comparison ? prev : next);
    }
    if (reduced) { finish(true); return; }
    document.addEventListener("visibilitychange", markHidden);
    const stop = playTimeline(duration, update, () => finish(), TIMING.scoreHoldMs);
    hurry.current = stop.hurry;
    return () => { stop(); document.removeEventListener("visibilitychange", markHidden); };
  }, [audio, failed, final, onComplete, payout, reduced, tier]);

  const targetRgb = comparison >= 1 ? result.targetRgb : renderedRgb(interpolateColor(mode, origin, result.target, comparison));
  const locked = stage !== "count";
  const verdict = !survival ? undefined : score >= survival.threshold ? "pass" : locked ? failed ? "fail" : "covered" : "pending";

  // Survival earns nothing until the count clears the cut. The multipliers join in once the accuracy is settled.
  const gained = survival ? frame.points : locked ? result.points : Math.floor(result.points * comparison);
  const liveTotal = locked ? earned + gained : Math.floor(earned) + gained;

  return (
    <>
    <header className="cm-mast"><LiveScore title={title} points={liveTotal} hits={skipped ? undefined : hits} /></header>
    <div className="cm-result" data-reveal={stage} data-instant={skipped || undefined} data-score-tier={locked ? tier : undefined} data-payout={payout ? "" : undefined}>
      <div className="cm-stage-head cm-result-head" data-screen-entry>
        <h1 id="game-title" className="sr-only">라운드 결과</h1>
        {survival && (
          <div className="cm-verdict" data-verdict={verdict} aria-hidden="true">
            <strong>{verdict === "pass" ? "통과" : verdict === "fail" ? "탈락" : verdict === "covered" ? "덧칠" : ""}</strong>
            <span>{survival.threshold}점 컷{hits > 0 && signatureMissed(final, result.items) && " · 서명 실패"}</span>
          </div>
        )}
        <div className="cm-accuracy">
          {locked && <span className="cm-score-label">정확도</span>}
          <div className="cm-score-line">
          <strong className="cm-score-digit" data-score={score} data-locked={locked && !skipped || undefined} aria-hidden="true">
            {[100, 10, 1].map(place => <ScoreReel key={place} place={place} value={final * comparison} />)}
          </strong>
          {payout?.steps.slice(0, hits).map(step => <Multiplier key={step.kind} kind={step.kind} factor={step.factor} colors={[rgbCss(result.targetRgb), rgbCss(result.guessRgb)]} still={quiet} />)}
          </div>
          {payout && <p className="cm-payout" ref={sum} data-shown={locked && !failed || undefined} aria-hidden="true">+{formatPoints(frame.points)}점</p>}
          {locked && !skipped && tier > 0 && tier < 100 && <span className="cm-score-tier" data-milestone={tier} aria-hidden="true" />}
          {locked && !skipped && tier === 0 && <span className="cm-score-lock" aria-hidden="true" />}
          <span role="status" className="sr-only">{(payout ? stage === "complete" : locked) ? `정확도 ${formatAccuracy(score)}${result.exact ? ", 완벽한 정답" : ""}${survival ? `, ${survival.threshold}점 컷, ${failed ? "탈락" : `통과, ${roundPoints(result, survival)}점 획득`}` : ""}, 누적 ${formatPoints(liveTotal)}점` : ""}</span>
        </div>
      </div>
      <div className="cm-comparison" ref={samples}>
        <ComparedSwatch rgb={targetRgb} kind="target">
          {locked && tier === 100 && !skipped && <span className="cm-perfect-wave" data-milestone="100" aria-hidden="true" />}
          {locked && <ColorCode name="목표색" rgb={result.targetRgb} />}
        </ComparedSwatch>
        <ComparedSwatch rgb={result.guessRgb} kind="guess">
          {locked && <ColorCode name="내가 고른 색" rgb={result.guessRgb} />}
        </ComparedSwatch>
      </div>
      {locked && result.rest && <p className="cm-rest"><i aria-hidden="true" style={{ background: rgbCss(result.rest.guessRgb) }} />두폭의 다른 색은 정확도 {shownAccuracy(result.rest)}</p>}
      {stage === "complete" && illusion && <BackgroundComparison result={result} round={round} />}
      {stage === "complete" && <ColorDetails target={result.target} guess={result.guess} mode={mode} />}
      <div className="cm-result-actions">
        <div className="cm-result-extras">{stage === "complete" && nextInfo}{soundControl}</div>
        <button className="cm-action" data-moves-on disabled={stage === "complete" && blocked} onClick={stage === "complete" ? onContinue : () => hurry.current?.(RUSH_MS)}>{stage !== "complete" ? "다음" : (survival ? !failed : round < ROUND_COUNT) ? "다음 라운드" : "최종 결과"}</button>
      </div>
    </div>
    </>
  );
}
