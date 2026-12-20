import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { ColorAudio, readSoundEnabled, saveSoundEnabled } from "../lib/color-audio";
import {
  CHANNELS, MAX_TOTAL, MODES, ROUND_COUNT, TIMING, exposureMs, formatPoints,
  initialGuess, makeTarget, sliderTrack, type Channel, type Hsl, type ModeId,
} from "../lib/color-game";
import { playScreenMotion, playTimeline, readMotionOverride, saveMotionOverride, systemReducesMotion, watchMotionPreference } from "../lib/color-motion";
import { readLegacyRecords, readRecords, writeRecords, type LegacyRecords, type Records } from "../lib/color-records";
import { evaluateColor, renderedRgb } from "../lib/perceptual-color";
import ColorResult, { Swatch, type Result } from "./ColorResult";
import "./color-memory.css";

type Session = { mode: ModeId; records: Records; legacy: LegacyRecords };
type Play = Session & { round: number; target: Hsl; guess: Hsl; results: Result[] };
type State = (Session & { phase: "ready" }) | (Play & { phase: "memory" | "reproduce" }) | (Play & { phase: "evaluate"; revealed: boolean })
  | (Session & { phase: "over"; results: Result[]; newRecord: boolean });
type Action = { type: "select"; mode: ModeId } | { type: "start"; target: Hsl } | { type: "continue"; target?: Hsl }
  | { type: "memorized" | "submit" | "revealed" | "reset" } | { type: "adjust"; channel: Channel; value: number };
type Screen = { current: State; incoming?: State; entering?: boolean };
type ScreenAction = Action | { type: "commit" } | { type: "entered" };

const sum = (results: Result[]) => results.reduce((total, result) => total + result.points, 0);
const ordinal = (value: number) => String(value).padStart(2, "0");
const init = (): Screen => ({ current: { phase: "ready", mode: "full", records: readRecords(), legacy: readLegacyRecords() } });

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "select":
      return state.phase === "ready" ? { ...state, mode: action.mode } : state;
    case "start":
      return state.phase === "ready" ? {
        ...state, phase: "memory", round: 1, target: action.target, guess: initialGuess(state.mode, action.target), results: [],
      } : state;
    case "memorized":
      return state.phase === "memory" ? { ...state, phase: "reproduce" } : state;
    case "adjust":
      return state.phase === "reproduce" ? { ...state, guess: { ...state.guess, [action.channel]: action.value } } : state;
    case "submit":
      if (state.phase !== "reproduce") return state;
      return { ...state, phase: "evaluate", revealed: false, results: [...state.results, evaluateColor(state.mode, state.target, state.guess)] };
    case "revealed":
      return state.phase === "evaluate" && !state.revealed ? { ...state, revealed: true } : state;
    case "continue": {
      if (state.phase !== "evaluate" || !state.revealed) return state;
      if (state.round === ROUND_COUNT) {
        const points = sum(state.results);
        const previousBest = state.records[state.mode]?.total;
        const newRecord = previousBest === undefined || points > previousBest;
        return {
          mode: state.mode, legacy: state.legacy, phase: "over", results: state.results, newRecord,
          records: newRecord ? { ...state.records, [state.mode]: { total: points, completedRounds: state.round } } : state.records,
        };
      }
      return action.target ? { ...state, phase: "memory", round: state.round + 1, target: action.target, guess: initialGuess(state.mode, action.target) } : state;
    }
    case "reset":
      return state.phase === "over" ? { phase: "ready", mode: state.mode, records: state.records, legacy: state.legacy } : state;
  }
}

function screenReducer(screen: Screen, action: ScreenAction): Screen {
  if (action.type === "commit") return screen.incoming ? { current: screen.incoming, entering: true } : screen;
  if (action.type === "entered") return screen.entering ? { current: screen.current } : screen;
  if (screen.incoming || (screen.entering && action.type !== "revealed")) return screen;
  const next = reducer(screen.current, action);
  if (next === screen.current) return screen;
  return next.phase === screen.current.phase ? { ...screen, current: next } : { current: screen.current, incoming: next };
}

function MemoryStage({ target, duration, covered, onDone }: { target: Hsl; duration: number; covered: boolean; onDone: () => void }) {
  const [tenths, setTenths] = useState(Math.ceil(duration / 100));

  useLayoutEffect(() => {
    if (covered) return;
    return playTimeline(duration, progress => setTenths(Math.ceil(duration * (1 - progress) / 100)), onDone);
  }, [covered, duration, onDone]);

  return (
    <>
      <div className="cm-stage-head" data-screen-entry>
        <h1 id="game-title">목표색을 기억하세요</h1>
        {!covered && <div className="cm-timer" role="timer" aria-label="남은 기억 시간">{(tenths / 10).toFixed(1)}</div>}
      </div>
      <div className="cm-sample cm-memory-sample">{!covered && <Swatch rgb={renderedRgb(target)} kind="target" />}</div>
    </>
  );
}

function Slider({ channel, color, onChange }: { channel: Channel; color: Hsl; onChange: (channel: Channel, value: number) => void }) {
  const { name, max, unit } = CHANNELS[channel];
  const value = color[channel];
  return (
    <div className="cm-slider-row">
      <label htmlFor={`channel-${channel}`}>{name}</label>
      <input className="cm-range" id={`channel-${channel}`} name={channel} type="range" min={0} max={max} step={1}
        aria-valuetext={`${value}${unit}`} value={value} onChange={event => onChange(channel, event.currentTarget.valueAsNumber)}
        style={{ "--cm-track": sliderTrack(channel, color) } as CSSProperties} />
    </div>
  );
}

export default function Home() {
  const [{ current: state, incoming, entering }, dispatch] = useReducer(screenReducer, undefined, init);
  const mode = MODES.find(item => item.id === state.mode)!;
  const phase = state.phase;
  const systemReduced = useSyncExternalStore(watchMotionPreference, systemReducesMotion);
  const [motionOverride, setMotionOverride] = useState(readMotionOverride);
  const [soundEnabled, setSoundEnabled] = useState(readSoundEnabled);
  const [audio] = useState(() => new ColorAudio());
  useEffect(() => () => audio.close(), [audio]);
  const reduced = systemReduced && !motionOverride;
  const main = useRef<HTMLElement>(null);
  const screenElement = useRef<HTMLDivElement>(null);
  const lastPhase = useRef(phase);
  const memorized = useCallback(() => dispatch({ type: "memorized" }), []);
  const revealed = useCallback(() => dispatch({ type: "revealed" }), []);
  const changeChannel = useCallback((channel: Channel, value: number) => dispatch({ type: "adjust", channel, value }), []);

  useLayoutEffect(() => {
    if (lastPhase.current === phase) return;
    lastPhase.current = phase;
    main.current?.focus({ preventScroll: true });
    if (phase !== "reproduce") window.scrollTo({ top: 0, behavior: "instant" });
  }, [phase]);

  useLayoutEffect(() => {
    const node = screenElement.current;
    if (!node || (!incoming && !entering)) return;
    const exit = !!incoming;
    // Keep the old stage mounted through its exit. On entry, don't fade the memory color.
    const done = () => dispatch({ type: exit ? "commit" : "entered" });
    if (reduced) { done(); return; }
    const layers = exit ? [] : [...node.querySelectorAll<HTMLElement>("[data-screen-entry]")];
    return playScreenMotion(layers.length ? layers : [node], exit, exit ? TIMING.exitMs : TIMING.enterMs, done);
  }, [incoming, entering, phase, reduced]);

  const shouldSave = state.phase === "over" && state.newRecord;
  useEffect(() => { if (shouldSave) writeRecords(state.records); }, [shouldSave, state.records]);
  const best = state.records[state.mode];
  const legacy = state.legacy[state.mode];
  const soundControl = <button className="cm-sound-toggle" type="button" aria-pressed={soundEnabled} onClick={() => {
    const next = !soundEnabled;
    audio.setEnabled(next);
    saveSoundEnabled(next);
    setSoundEnabled(next);
  }}>효과음 <span aria-hidden="true">{soundEnabled ? "켜짐" : "꺼짐"}</span></button>;
  const motionControl = (systemReduced || motionOverride) && (
    <div className="cm-motion-control">
      <span>{reduced ? "기기 설정에 따라 연출을 생략해요." : "이 게임에서 연출을 켰어요."}</span>
      <button type="button" onClick={() => {
        const next = !motionOverride;
        saveMotionOverride(next);
        setMotionOverride(next);
      }}>{reduced ? "연출 켜기" : "기기 설정 따르기"}</button>
    </div>
  );

  return (
    <div className="cm-app" data-effects={reduced ? "off" : "on"}>
      <a className="cm-skip" href="#game">게임으로 바로 가기</a>
      <div className="cm-shell">
        <main id="game" ref={main} tabIndex={-1} data-stage={phase} aria-labelledby={incoming ? undefined : "game-title"}>
          <div ref={screenElement} key={phase} className="cm-screen" data-transition={incoming ? "exit" : entering ? "enter" : "idle"} data-screen={phase} inert={!!incoming || (entering && phase !== "memory" && phase !== "evaluate")}>
          {state.phase === "evaluate" || state.phase === "over" ? <div className="cm-mast cm-mast-spacer" aria-hidden="true" /> : state.phase !== "ready" && (
            <header className="cm-mast" data-screen-entry={phase === "memory" ? "" : undefined}>
              <span className="cm-mast-name">색을 기억하다</span>
              <div><span lang="en">{mode.name}</span><span className="cm-round-number" key={state.round} aria-label={`라운드 ${state.round} / ${ROUND_COUNT}`}>{ordinal(state.round)} / {ordinal(ROUND_COUNT)}</span></div>
            </header>
          )}
          {state.phase === "ready" ? (
            <div className="cm-ready">
              <div className="cm-front-title">
                <h1 id="game-title">색을<br />기억하다</h1>
                <p>잠깐 본 색을, 기억만으로 재현하세요.</p>
                <span className="cm-front-rounds">{ROUND_COUNT}라운드</span>
              </div>
              <div className="cm-setup">
                <fieldset className="cm-modes">
                  <legend>모드 선택</legend>
                  {MODES.map((item, index) => (
                    <label key={item.id} className="cm-mode">
                      <input type="radio" className="sr-only" name="mode" value={item.id} checked={item.id === mode.id}
                        aria-label={item.name} aria-describedby={`mode-info-${item.id}`} onChange={() => dispatch({ type: "select", mode: item.id })} />
                      <span className="cm-mode-number" aria-hidden="true">{ordinal(index + 1)}</span>
                      <span className="cm-mode-copy"><span lang="en">{item.name}</span><small id={`mode-info-${item.id}`}>{item.description}</small></span>
                      <span className="cm-mode-mark" aria-hidden="true" />
                    </label>
                  ))}
                </fieldset>
                <div className="cm-ready-actions">
                  <div className="cm-records">
                    <p className="cm-record">최고 기록 <strong>{best ? `${formatPoints(best.total)}점` : "—"}</strong></p>
                    {legacy && <p className="cm-record cm-legacy">이전 채점 기록 <strong>{formatPoints(legacy.points / 10)}점</strong></p>}
                  </div>
                  <button className="cm-action" onClick={() => {
                    if (soundEnabled) audio.unlock();
                    dispatch({ type: "start", target: makeTarget(state.mode) });
                  }}>게임 시작</button>
                </div>
                <div className="cm-preferences">{soundControl}{motionControl}</div>
              </div>
            </div>
          ) : (
            <>
              {state.phase === "memory" && <MemoryStage key={state.round} target={state.target} duration={exposureMs(state.round)} onDone={memorized} covered={!!incoming} />}
              {state.phase === "reproduce" && (
                <>
                  <div className="cm-stage-head"><h1 id="game-title">기억한 색을 맞추세요</h1><p>시간 제한 없음</p></div>
                  <div className="cm-sample"><Swatch rgb={renderedRgb(state.guess)} kind="guess" /></div>
                  <div className="cm-play-actions">
                    <div className="cm-controls" role="group" aria-label="색상 조절">
                      {mode.channels.map(channel => <Slider key={channel} channel={channel} color={state.guess} onChange={changeChannel} />)}
                    </div>
                    <button className="cm-action" onClick={() => {
                      if (soundEnabled) audio.unlock();
                      dispatch({ type: "submit" });
                    }}>색 제출</button>
                  </div>
                  <div className="cm-preferences">{soundControl}{motionControl}</div>
                </>
              )}
              {state.phase === "evaluate" && (
                <ColorResult result={state.results[state.results.length - 1]!} mode={state.mode}
                  round={state.round} reduced={reduced} audio={audio} soundControl={soundControl} onComplete={revealed}
                  onContinue={() => dispatch({ type: "continue", target: state.round < ROUND_COUNT ? makeTarget(state.mode, state.target) : undefined })} />
              )}
              {state.phase === "over" && (
                <div className="cm-over">
                  <div className="cm-accuracy">
                    <h1 id="game-title">총점</h1>
                    <div className="cm-total"><strong data-total>{formatPoints(sum(state.results))}</strong><span>/{MAX_TOTAL}</span></div>
                  </div>
                  <button className="cm-action" onClick={() => dispatch({ type: "reset" })}>다시 플레이</button>
                </div>
              )}
            </>
          )}
          </div>
        </main>
      </div>
    </div>
  );
}
