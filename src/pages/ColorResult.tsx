import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ColorAudio } from "../lib/color-audio";
import { ROUND_COUNT, TIMING, formatAccuracy, type ModeId } from "../lib/color-game";
import { playTimeline, scoreDigitFrame, scoreRevealProgress } from "../lib/color-motion";
import { highestMilestone, interpolateColor, renderedRgb, revealStartColor, rgbCss, rgbHex, swatchCodeInk, type evaluateColor, type RGB } from "../lib/perceptual-color";

export type Result = ReturnType<typeof evaluateColor>;

export const Swatch = memo(function Swatch({ rgb, kind }: { rgb: RGB; kind: "target" | "guess" }) {
  return <div className="cm-swatch" data-swatch={kind} role="img" aria-label={kind === "target" ? "목표색" : "내 색"} style={{ backgroundColor: rgbCss(rgb) }} />;
});

type Frame = { score: number; comparison: number; stage: "count" | "settle" | "complete"; skipped?: boolean };
const FIRST_FRAME: Frame = { score: 0, comparison: 0, stage: "count" };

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

export default function ColorResult({ result, mode, round, reduced, audio, soundControl, onComplete, onContinue }: {
  result: Result; mode: ModeId; round: number; reduced: boolean; audio: ColorAudio; soundControl: ReactNode;
  onComplete: () => void; onContinue: () => void;
}) {
  const [frame, setFrame] = useState(FIRST_FRAME);
  const settled = useRef(false);
  const announced = useRef(false);
  const origin = useMemo(() => revealStartColor(mode, result), [mode, result]);
  const { score, stage, skipped, comparison } = frame;
  const final = result.exact ? 100 : Math.min(99, Math.round(result.accuracy));
  const tier = highestMilestone(final, result.exact);

  useLayoutEffect(() => {
    if (settled.current) return;
    const duration = TIMING.countMs + TIMING.settleMs;
    let lastScore = 0;
    let wasHidden = document.hidden;
    const markHidden = () => { if (document.hidden) wasHidden = true; };

    function announce(delay = 0) {
      if (announced.current) return;
      announced.current = true;
      audio.play(tier, delay);
    }

    function finish(skip = false) {
      if (settled.current) return;
      settled.current = true;
      announce();
      setFrame({ score: final, comparison: 1, stage: "complete", skipped: skip });
      onComplete();
    }
    function update(progress: number) {
      const elapsed = progress * duration;
      const locked = elapsed >= TIMING.countMs;
      const comparison = scoreRevealProgress(elapsed / TIMING.countMs);
      const score = locked ? final : Math.floor(final * comparison);
      const steps = score - lastScore;
      // Usually one new point per frame; keep skipped display frames audible too.
      // Don't replay a backlog when the browser resumes a suspended timeline.
      let chimeDelay = 0;
      if (steps > 0 && !wasHidden && !document.hidden) {
        const spacing = Math.min(.013, .045 / steps);
        for (let step = 0; step < steps; step++) audio.play("tick", step * spacing);
        chimeDelay = (steps - 1) * spacing + .025;
      }
      if (locked) announce(chimeDelay);
      lastScore = score;
      wasHidden = document.hidden;
      if (progress === 1) { finish(); return; }
      const next: Frame = { score, comparison, stage: locked ? "settle" : "count" };
      setFrame(prev => prev.score === next.score && prev.stage === next.stage && prev.comparison === next.comparison ? prev : next);
    }
    if (reduced) { finish(true); return; }
    document.addEventListener("visibilitychange", markHidden);
    const stop = playTimeline(duration, update, () => finish(), TIMING.scoreHoldMs);
    return () => { stop(); document.removeEventListener("visibilitychange", markHidden); };
  }, [audio, final, onComplete, reduced, tier]);

  const targetRgb = comparison >= 1 ? result.targetRgb : renderedRgb(interpolateColor(mode, origin, result.target, comparison));
  const locked = stage !== "count";

  return (
    <div className="cm-result" data-reveal={stage} data-instant={skipped || undefined} data-score-tier={locked ? tier : undefined}>
      <div className="cm-stage-head cm-result-head" data-screen-entry>
        <h1 id="game-title" className="sr-only">라운드 결과</h1>
        <div className="cm-accuracy">
          {locked && <span className="cm-score-label">정확도</span>}
          <strong className="cm-score-digit" data-score={score} data-locked={locked && !skipped || undefined} aria-hidden="true">
            {[100, 10, 1].map(place => <ScoreReel key={place} place={place} value={final * comparison} />)}
          </strong>
          {locked && !skipped && tier > 0 && tier < 100 && <span className="cm-score-tier" data-milestone={tier} aria-hidden="true" />}
          {locked && !skipped && tier === 0 && <span className="cm-score-lock" aria-hidden="true" />}
          <span role="status" className="sr-only">{locked ? `정확도 ${formatAccuracy(score)}${result.exact ? ", 완벽한 정답" : ""}` : ""}</span>
        </div>
      </div>
      <div className="cm-comparison">
        <div className="cm-target-sample">
          <Swatch rgb={targetRgb} kind="target" />
          {locked && tier === 100 && !skipped && <span className="cm-perfect-wave" data-milestone="100" aria-hidden="true" />}
          {locked && <ColorCode name="목표색" rgb={result.targetRgb} />}
        </div>
        <div className="cm-target-sample">
          <Swatch rgb={result.guessRgb} kind="guess" />
          {locked && <ColorCode name="내가 고른 색" rgb={result.guessRgb} />}
        </div>
      </div>
      <div className="cm-result-actions">
        {soundControl}
        {stage === "complete" && <button className="cm-action" onClick={onContinue}>{round < ROUND_COUNT ? "다음 라운드" : "최종 결과"}</button>}
      </div>
    </div>
  );
}
