import { useEffect, useRef, useState } from "react";
import type { NextCase, SurvivalRound } from "../lib/color-survival";
import { isExposed } from "../lib/color-survival";
import "./round-briefing.css";

const INTRO_MS = 5000;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}초`;
const times = (factor: number) => `×${factor}`;

/** What a round asks for. `factor` is what items did to the time to look. */
export function RoundFacts({ exposureMs, factor = 1, survival }: { exposureMs: number; factor?: number; survival?: SurvivalRound }) {
  return (
    <dl className="rb-facts">
      {survival && <div><dt>컷</dt><dd>{survival.threshold}점</dd></div>}
      <div><dt>색을 보는 시간</dt><dd>{factor !== 1 && <b>{times(factor)}</b>}{seconds(exposureMs)}</dd></div>
      {survival && <div><dt>기본 배율</dt><dd>{times(survival.step)}</dd></div>}
    </dl>
  );
}

export function RoundIntro({ round, exposureMs, factor, survival, leaving, onDone }: {
  round: number; exposureMs: number; factor: number; survival?: SurvivalRound; leaving: boolean; onDone: () => void;
}) {
  useEffect(() => {
    if (leaving) return;
    const timer = setTimeout(onDone, INTRO_MS);
    const enter = (event: KeyboardEvent) => {
      // Holding Enter from the button before must not skip this too.
      if (event.key !== "Enter" || event.repeat) return;
      event.preventDefault();
      onDone();
    };
    addEventListener("keydown", enter);
    return () => { clearTimeout(timer); removeEventListener("keydown", enter); };
  }, [leaving, onDone]);
  return (
    <div className="rb-intro">
      <h1 id="game-title">{round}라운드</h1>
      <RoundFacts exposureMs={exposureMs} factor={factor} survival={survival} />
      <button type="button" className="rb-skip" data-moves-on onClick={onDone}>&gt; SKIP<kbd>Enter</kbd></button>
    </div>
  );
}

const condition = ({ from, to }: NextCase) => from === 0 ? `${to + 1}점 미만` : to === 100 ? `${from}점 이상` : `${from}~${to}점`;

function CaseRow({ label, next }: { label: string; next?: SurvivalRound }) {
  return (
    <tr data-over={!next || undefined}>
      <th scope="row">{label}</th>
      {next ? <><td>{next.threshold}점 컷</td><td>{isExposed(next) && <b>×2</b>}{seconds(next.exposureMs)}</td><td>{times(next.step)}</td></> : <td colSpan={3}>탈락</td>}
    </tr>
  );
}

/** Opens what is known about the next round: one answer, or one line per accuracy that would change it. */
export function NextRound({ round, cases, skipped, lit }: { round: number; lit?: boolean; cases: () => NextCase[]; /** The next round if this one is skipped with an item in hand. */ skipped?: () => SurvivalRound | undefined }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  const list = open ? cases() : [];
  const settled = list.length === 1 ? list[0]!.next : undefined;
  return <>
    <button type="button" className="rb-open" data-lit={lit || undefined} aria-haspopup="dialog" onClick={() => setOpen(true)}>다음 라운드 정보</button>
    {open && (
      <dialog ref={dialog} className="rb-next" aria-labelledby="next-round-title" onClose={() => setOpen(false)}
        onKeyDown={event => event.stopPropagation()} onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
        <div>
          <header><h2 id="next-round-title">{round}라운드</h2><button type="button" className="cm-daily-text-button" onClick={() => dialog.current?.close()}>닫기</button></header>
          {settled && !skipped ? <RoundFacts survival={settled} exposureMs={settled.exposureMs} factor={isExposed(settled) ? 2 : 1} /> : <>
            <p>이번 정확도에 따라 달라져요.</p>
            <table>
              <thead><tr><th scope="col">이번 정확도</th><th scope="col">컷</th><th scope="col">보는 시간</th><th scope="col">배율</th></tr></thead>
              <tbody>
                {list.map(item => <CaseRow key={item.from} label={condition(item)} next={item.next} />)}
                {skipped && <CaseRow label="여백을 쓰면" next={skipped()} />}
              </tbody>
            </table>
          </>}
        </div>
      </dialog>
    )}
  </>;
}
