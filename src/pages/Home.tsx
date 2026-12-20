import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { ColorAudio, readSoundEnabled, saveSoundEnabled } from "../lib/color-audio";
import { dailyPalette, formatDailyDay, saveDailyBest, scoreHundredths, type Daily } from "../lib/color-daily";
import {
  CHANNELS, MAX_TOTAL, MODES, ROUND_COUNT, TIMING, exposureMs, formatPoints,
  initialGuess, makeTarget, sliderTrack, type Channel, type Hsl, type ModeId,
} from "../lib/color-game";
import { illusionSurround, readVariant, saveVariant, type Variant } from "../lib/color-illusion";
import { playScreenMotion, playTimeline, readMotionEnabled, saveMotionEnabled } from "../lib/color-motion";
import { readGameRecords, readLegacyRecords, writeGameRecord, type LegacyRecords, type Records } from "../lib/color-records";
import { evaluateColor, renderedRgb } from "../lib/perceptual-color";
import { DailyEntry, dailyTitle } from "./ColorDaily";
import ColorResult, { RoundRecaps, Swatch, type Result } from "./ColorResult";
import "./color-memory.css";

type Session = { mode: ModeId; variant: Variant; daily?: Daily & { previousMode: ModeId }; records: Record<Variant, Records>; legacy: LegacyRecords };
type Play = Session & { round: number; target: Hsl; guess: Hsl; results: Result[] };
type State = (Session & { phase: "ready" }) | (Play & { phase: "memory" | "reproduce" }) | (Play & { phase: "evaluate"; revealed: boolean })
  | (Session & { phase: "over"; results: Result[]; newRecord: boolean });
type Action = { type: "select"; mode: ModeId } | { type: "variant"; variant: Variant } | { type: "start"; daily?: Daily; target: Hsl } | { type: "continue"; target?: Hsl }
  | { type: "memorized" | "submit" | "revealed" | "reset" } | { type: "adjust"; channel: Channel; value: number };
type Screen = { current: State; incoming?: State; entering?: boolean };
type ScreenAction = Action | { type: "commit" } | { type: "entered" };

const sum = (results: Result[]) => results.reduce((total, result) => total + result.points, 0);
const ordinal = (value: number) => String(value).padStart(2, "0");
const init = (): Screen => ({ current: {
  phase: "ready", mode: "full", variant: readVariant(), legacy: readLegacyRecords(),
  records: { standard: readGameRecords("standard"), illusion: readGameRecords("illusion") },
} });

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "select":
      return state.phase === "ready" ? { ...state, mode: action.mode } : state;
    case "variant":
      return state.phase === "ready" ? { ...state, variant: action.variant } : state;
    case "start": {
      if (state.phase !== "ready") return state;
      const mode = action.daily ? "full" : state.mode;
      return {
        ...state, mode, daily: action.daily && { ...action.daily, previousMode: state.mode }, phase: "memory",
        round: 1, target: action.target, guess: initialGuess(mode, action.target), results: [],
      };
    }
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
        const bucket = state.records[state.variant];
        const previousBest = bucket[state.mode]?.total;
        const newRecord = !state.daily && (previousBest === undefined || points > previousBest);
        return {
          mode: state.mode, variant: state.variant, daily: state.daily, legacy: state.legacy, phase: "over", results: state.results, newRecord,
          records: newRecord ? { ...state.records, [state.variant]: { ...bucket, [state.mode]: { total: points, completedRounds: state.round } } } : state.records,
        };
      }
      return action.target ? { ...state, phase: "memory", round: state.round + 1, target: action.target, guess: initialGuess(state.mode, action.target) } : state;
    }
    case "reset":
      return state.phase === "over" ? { phase: "ready", mode: state.daily?.previousMode ?? state.mode, variant: state.variant, records: state.records, legacy: state.legacy } : state;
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

function GameSample({ color, kind, surround }: { color?: Hsl; kind: "target" | "guess"; surround?: string }) {
  return (
    <div className={`cm-sample${kind === "target" ? " cm-memory-sample" : ""}`} data-surround={surround ? "illusion" : undefined}
      style={surround ? { "--cm-surround": surround } as CSSProperties : undefined}>
      {color && <Swatch rgb={renderedRgb(color)} kind={kind} />}
    </div>
  );
}

function MemoryStage({ target, duration, covered, onDone, surround }: { target: Hsl; duration: number; covered: boolean; onDone: () => void; surround?: string }) {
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
      <GameSample kind="target" color={covered ? undefined : target} surround={surround} />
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
  const illusion = state.variant === "illusion" && !state.daily;
  const [motionEnabled, setMotionEnabled] = useState(readMotionEnabled);
  const [soundEnabled, setSoundEnabled] = useState(readSoundEnabled);
  const [audio] = useState(() => new ColorAudio());
  useEffect(() => () => audio.close(), [audio]);
  const reduced = !motionEnabled;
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
  const dailyOver = state.phase === "over" ? state.daily?.day : undefined;
  const total = state.phase === "over" ? sum(state.results) : 0;
  const { variant, mode: modeId } = state;
  useEffect(() => { if (shouldSave) writeGameRecord(variant, modeId, total); }, [shouldSave, variant, modeId, total]);
  useEffect(() => { if (dailyOver) saveDailyBest(dailyOver, scoreHundredths(total)); }, [dailyOver, total]);
  const best = state.records[variant][modeId];
  const legacy = !illusion && state.legacy[modeId];
  const soundControl = <button className="cm-preference-toggle" type="button" aria-pressed={soundEnabled} onClick={() => {
    const next = !soundEnabled;
    audio.setEnabled(next);
    saveSoundEnabled(next);
    setSoundEnabled(next);
  }}>효과음 <span aria-hidden="true">{soundEnabled ? "켜짐" : "꺼짐"}</span></button>;
  const motionControl = <button className="cm-preference-toggle" type="button" aria-pressed={motionEnabled} onClick={() => {
    const next = !motionEnabled;
    saveMotionEnabled(next);
    setMotionEnabled(next);
  }}>연출 <span aria-hidden="true">{motionEnabled ? "켜짐" : "꺼짐"}</span></button>;

  return (
    <div className="cm-app" data-effects={reduced ? "off" : "on"}>
      <a className="cm-skip" href="#game">게임으로 바로 가기</a>
      <div className="cm-shell">
        <main id="game" ref={main} tabIndex={-1} data-stage={phase} aria-labelledby={incoming ? undefined : "game-title"}>
          <div ref={screenElement} key={phase} className="cm-screen" data-transition={incoming ? "exit" : entering ? "enter" : "idle"} data-screen={phase} inert={!!incoming || (entering && phase !== "memory" && phase !== "evaluate")}>
          {state.phase === "evaluate" || state.phase === "over" ? <div className="cm-mast cm-mast-spacer" aria-hidden="true" /> : state.phase !== "ready" && (
            <header className="cm-mast" data-screen-entry={phase === "memory" ? "" : undefined}>
              <span className="cm-mast-name">{state.daily ? dailyTitle : "색을 기억하다"}</span>
              <div>{illusion && <span className="cm-illusion-tag">착시 모드</span>}<span lang="en">{mode.name}</span><span className="cm-round-number" key={state.round} aria-label={`라운드 ${state.round} / ${ROUND_COUNT}`}>{ordinal(state.round)} / {ordinal(ROUND_COUNT)}</span></div>
            </header>
          )}
          {state.phase === "ready" ? (
            <div className="cm-ready">
              <div className="cm-front-title">
                <h1 id="game-title">색을<br />기억하다</h1>
                <p>잠깐 본 색을, 기억만으로 재현하세요.</p>
                <span className="cm-front-rounds">{ROUND_COUNT}라운드</span>
                <DailyEntry onStart={daily => {
                  if (soundEnabled) audio.unlock();
                  dispatch({ type: "start", daily, target: dailyPalette(daily.day)[0]! });
                }} />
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
                <button className="cm-illusion-switch" type="button" role="switch" aria-checked={illusion} aria-label="착시 모드" aria-describedby="illusion-hint"
                  onClick={() => {
                    const next = illusion ? "standard" : "illusion";
                    saveVariant(next);
                    dispatch({ type: "variant", variant: next });
                  }}>
                  <span><strong>착시 모드</strong><small id="illusion-hint">기억할 때와 맞출 때 배경이 달라져요.</small></span>
                  <span className="cm-illusion-toggle" aria-hidden="true"><span>{illusion ? "켜짐" : "꺼짐"}</span><i /></span>
                </button>
                <div className="cm-ready-actions">
                  <div className="cm-records">
                    <p className="cm-record">{illusion ? "착시 최고 기록" : "최고 기록"} <strong>{best ? `${formatPoints(best.total)}점` : "—"}</strong></p>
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
              {state.phase === "memory" && <MemoryStage key={state.round} target={state.target} duration={exposureMs(state.round)} onDone={memorized} covered={!!incoming}
                surround={illusion ? illusionSurround(state.round, "memory") : undefined} />}
              {state.phase === "reproduce" && (
                <>
                  <div className="cm-stage-head"><h1 id="game-title">기억한 색을 맞추세요</h1><p>시간 제한 없음</p></div>
                  <GameSample kind="guess" color={state.guess} surround={illusion ? illusionSurround(state.round, "reproduce") : undefined} />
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
                   round={state.round} illusion={illusion} reduced={reduced} audio={audio} soundControl={soundControl} onComplete={revealed}
                  onContinue={() => dispatch({ type: "continue", target: state.round === ROUND_COUNT ? undefined
                    : state.daily ? dailyPalette(state.daily.day)[state.round] : makeTarget(state.mode, state.target) })} />
              )}
              {state.phase === "over" && (
                <div className="cm-over">
                  <div className="cm-accuracy">
                     <h1 id="game-title">{state.daily ? `${dailyTitle} 총점` : illusion ? "착시 모드 총점" : "총점"}</h1>
                     <div className="cm-total"><strong data-total>{formatPoints(total)}</strong><span>/{MAX_TOTAL}</span></div>
                  </div>
                   {state.daily && <time className="cm-daily-result-date" dateTime={state.daily.day}>{formatDailyDay(state.daily.day)}</time>}
                   <RoundRecaps results={state.results} mode={state.mode} illusion={illusion} />
                   <button className="cm-action" onClick={() => dispatch({ type: "reset" })}>{state.daily ? "시작 화면으로" : "다시 플레이"}</button>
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
