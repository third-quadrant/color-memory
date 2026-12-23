// @refresh reset
// A live edit restarts the game: a kept session may not have the fields new code expects.
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { ColorAudio, readSoundEnabled, saveSoundEnabled } from "../lib/color-audio";
import { dailyDay, dailyPalette, formatDailyDay, saveDailyBest, scoreHundredths, type Daily } from "../lib/color-daily";
import {
  CHANNELS, MAX_TOTAL, MODES, ROUND_COUNT, TIMING, exposureMs, formatPoints,
  initialGuess, makeTarget, sliderTrack, type Channel, type Hsl, type ModeId,
} from "../lib/color-game";
import {
  AFTERIMAGE_MS, MAX_ITEMS, itemEffect, itemRule, readItemsEnabled, rollItems, saveItemsEnabled, type ItemEffect, type ItemId,
} from "../lib/color-items";
import { illusionSurround, readVariant, saveVariant, type Variant } from "../lib/color-illusion";
import { playScreenMotion, playTimeline, readMotionEnabled, saveMotionEnabled } from "../lib/color-motion";
import { readGameRecords, readLegacyRecords, writeGameRecord, type LegacyRecords, type Records } from "../lib/color-records";
import {
  itemOffers, pointMultiplier, readSurvivalEnabled, readSurvivalRecords, saveSurvivalEnabled, shownAccuracy, survivalRounds, survivalScore, survives, writeSurvivalRecord,
  type SurvivalRecords,
} from "../lib/color-survival";
import { rankableDay, type Board } from "../lib/color-ranking";
import { readNickname, saveNickname } from "../lib/ranking-client";
import { evaluateColor, renderedRgb } from "../lib/perceptual-color";
import { DailyEntry, dailyTitle } from "./ColorDaily";
import { ItemReward, ItemTray, SliderMarks } from "./ColorItems";
import { RankingDialog, RankingEntry, RankingSubmit } from "./ColorRanking";
import ColorResult, { LiveScore, RoundRecaps, Swatch, type Result } from "./ColorResult";
import "./color-memory.css";

type Session = { mode: ModeId; variant: Variant; survival: boolean; itemMode: boolean; survivalRecords: SurvivalRecords; itemRecords: SurvivalRecords; daily?: Daily & { previousMode: ModeId }; records: Record<Variant, Records>; legacy: LegacyRecords };
type Play = Session & { round: number; target: Hsl; guess: Hsl; results: Result[]; items: ItemId[]; used?: ItemEffect };
type State = (Session & { phase: "ready" }) | (Play & { phase: "memory" | "reproduce" }) | (Play & { phase: "evaluate"; revealed: boolean; offer: ItemId[]; gained?: ItemId })
  | (Session & { phase: "over"; results: Result[]; newRecord: boolean });
type Action = { type: "select"; mode: ModeId } | { type: "variant"; variant: Variant } | { type: "survival"; survival: boolean } | { type: "items"; itemMode: boolean } | { type: "start"; daily?: Daily; target: Hsl } | { type: "continue"; target?: Hsl }
  | { type: "memorized" | "revealed" | "reset" | "decline" } | { type: "submit"; rolled: ItemId[] }
  | { type: "use"; index: number; rolls: [number, number]; target: Hsl } | { type: "take"; id: ItemId; replace?: number } | { type: "adjust"; channel: Channel; value: number };
type Screen = { current: State; incoming?: State; entering?: boolean };
type ScreenAction = Action | { type: "commit" } | { type: "entered" };

const sum = (results: Result[]) => results.reduce((total, result) => total + result.points, 0);
// The daily challenge always keeps its five rounds, whatever the start screen has selected.
const isSurvival = (state: State) => state.survival && !state.daily;
const isItems = (state: State) => isSurvival(state) && state.itemMode;
const recordsKey = (state: State) => state.itemMode ? "itemRecords" as const : "survivalRecords" as const;
const session = ({ mode, variant, survival, itemMode, survivalRecords, itemRecords, daily, records, legacy }: Session): Session => ({ mode, variant, survival, itemMode, survivalRecords, itemRecords, daily, records, legacy });
const ordinal = (value: number) => String(value).padStart(2, "0");
const init = (): Screen => ({ current: {
  phase: "ready", mode: "full", variant: readVariant(), survival: readSurvivalEnabled(), survivalRecords: readSurvivalRecords(),
  itemMode: readItemsEnabled(), itemRecords: readSurvivalRecords(true), legacy: readLegacyRecords(),
  records: { standard: readGameRecords("standard"), illusion: readGameRecords("illusion") },
} });

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "select":
      return state.phase === "ready" ? { ...state, mode: action.mode } : state;
    case "variant":
      return state.phase === "ready" ? { ...state, variant: action.variant } : state;
    case "survival":
      return state.phase === "ready" ? { ...state, survival: action.survival } : state;
    case "items":
      return state.phase === "ready" ? { ...state, itemMode: action.itemMode } : state;
    case "start": {
      if (state.phase !== "ready" && !(state.phase === "over" && isSurvival(state))) return state;
      const mode = action.daily ? "full" : state.mode;
      return {
        ...session(state), mode, daily: action.daily && { ...action.daily, previousMode: state.mode }, phase: "memory",
        round: 1, target: action.target, guess: initialGuess(mode, action.target), results: [], items: [],
      };
    }
    case "memorized":
      return state.phase === "memory" ? { ...state, phase: "reproduce" } : state;
    case "adjust":
      return state.phase === "reproduce" ? { ...state, guess: { ...state.guess, [action.channel]: action.value } } : state;
    case "use": {
      const id = state.phase === "reproduce" && isItems(state) && !state.used ? state.items[action.index] : undefined;
      if (!id || state.phase !== "reproduce") return state;
      const items = state.items.filter((_, index) => index !== action.index);
      const result = evaluateColor(state.mode, state.target, state.guess);
      if (id === "blank") return {
        ...state, phase: "memory", items, round: state.round + 1, results: [...state.results, { ...result, item: id }],
        target: action.target, guess: initialGuess(state.mode, action.target),
      };
      return { ...state, items, used: itemEffect(id, { mode: state.mode, target: state.target, guess: state.guess, accuracy: shownAccuracy(result), rolls: action.rolls }) };
    }
    case "submit": {
      if (state.phase !== "reproduce") return state;
      const result: Result = { ...evaluateColor(state.mode, state.target, state.guess), item: state.used?.id };
      const results = [...state.results, result];
      const size = isItems(state) ? itemOffers(state.mode, results).at(-1)! : 0;
      return { ...state, phase: "evaluate", revealed: false, results, gained: undefined, offer: action.rolled.slice(0, size) };
    }
    case "revealed": {
      if (state.phase !== "evaluate" || state.revealed) return state;
      const [only, another] = state.offer;
      return only && !another && state.items.length < MAX_ITEMS
        ? { ...state, revealed: true, items: [...state.items, only], offer: [], gained: only } : { ...state, revealed: true };
    }
    case "take": {
      if (state.phase !== "evaluate" || !state.revealed || !state.offer.includes(action.id)) return state;
      const { replace } = action;
      if (replace === undefined ? state.items.length >= MAX_ITEMS : !state.items[replace]) return state;
      const items = replace === undefined ? [...state.items, action.id] : state.items.map((id, index) => index === replace ? action.id : id);
      return { ...state, items, offer: [], gained: action.id };
    }
    case "decline":
      return state.phase === "evaluate" && state.revealed && state.items.length >= MAX_ITEMS ? { ...state, offer: [] } : state;
    case "continue": {
      if (state.phase !== "evaluate" || !state.revealed || state.offer.length) return state;
      if (isSurvival(state)) {
        if (!survives(state.results[state.round - 1]!, survivalRounds(state.results)[state.round - 1]!)) {
          const record = survivalScore(state.results);
          const key = recordsKey(state);
          const bucket = state[key][state.variant];
          const newRecord = record.points > (bucket[state.mode]?.points ?? 0);
          return {
            ...session(state), phase: "over", results: state.results, newRecord,
            [key]: newRecord ? { ...state[key], [state.variant]: { ...bucket, [state.mode]: record } } : state[key],
          };
        }
      } else if (state.round === ROUND_COUNT) {
        const points = sum(state.results);
        const bucket = state.records[state.variant];
        const previousBest = bucket[state.mode]?.total;
        const newRecord = !state.daily && (previousBest === undefined || points > previousBest);
        return {
          ...session(state), phase: "over", results: state.results, newRecord,
          records: newRecord ? { ...state.records, [state.variant]: { ...bucket, [state.mode]: { total: points, completedRounds: state.round } } } : state.records,
        };
      }
      return action.target ? { ...state, phase: "memory", round: state.round + 1, target: action.target, guess: initialGuess(state.mode, action.target), used: undefined } : state;
    }
    case "reset":
      return state.phase === "over" ? { ...session(state), phase: "ready", mode: state.daily?.previousMode ?? state.mode, daily: undefined } : state;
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

function Slider({ channel, color, effect, onChange }: { channel: Channel; color: Hsl; effect?: ItemEffect; onChange: (channel: Channel, value: number) => void }) {
  const { name, max, unit } = CHANNELS[channel];
  const value = color[channel];
  return (
    <div className="cm-slider-row">
      <label htmlFor={`channel-${channel}`}>{name}</label>
      <div className="cm-range-wrap">
      <input className="cm-range" id={`channel-${channel}`} name={channel} type="range" min={0} max={max} step={1}
        aria-valuetext={`${value}${unit}`} value={value} onChange={event => onChange(channel, event.currentTarget.valueAsNumber)}
        style={{ "--cm-track": sliderTrack(channel, color) } as CSSProperties} />
      <SliderMarks channel={channel} effect={effect} />
      </div>
    </div>
  );
}

export default function Home() {
  const [{ current: state, incoming, entering }, dispatch] = useReducer(screenReducer, undefined, init);
  const mode = MODES.find(item => item.id === state.mode)!;
  const phase = state.phase;
  const illusion = state.variant === "illusion" && !state.daily;
  const survival = isSurvival(state);
  const itemMode = isItems(state);
  const [replaying, setReplaying] = useState(false);
  const [motionEnabled, setMotionEnabled] = useState(readMotionEnabled);
  const [soundEnabled, setSoundEnabled] = useState(readSoundEnabled);
  const [nickname, setNickname] = useState(readNickname);
  const [openBoard, setOpenBoard] = useState<Board>();
  const changeNickname = (next: string) => { saveNickname(next); setNickname(next); };
  const [audio] = useState(() => new ColorAudio());
  useEffect(() => () => audio.close(), [audio]);
  const reduced = !motionEnabled;
  const main = useRef<HTMLElement>(null);
  const screenElement = useRef<HTMLDivElement>(null);
  const lastPhase = useRef(phase);
  const memorized = useCallback(() => dispatch({ type: "memorized" }), []);
  const revealed = useCallback(() => dispatch({ type: "revealed" }), []);
  const changeChannel = useCallback((channel: Channel, value: number) => dispatch({ type: "adjust", channel, value }), []);

  useEffect(() => {
    if (!replaying) return;
    const timer = setTimeout(() => setReplaying(false), AFTERIMAGE_MS);
    return () => clearTimeout(timer);
  }, [replaying]);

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
  const total = state.phase !== "over" ? 0 : survival ? survivalScore(state.results).points : sum(state.results);
  const { variant, mode: modeId } = state;
  const bestSurvival = state[recordsKey(state)][variant][modeId];
  useEffect(() => {
    if (!shouldSave) return;
    if (!survival) writeGameRecord(variant, modeId, total);
    else if (bestSurvival) writeSurvivalRecord(variant, modeId, bestSurvival, itemMode);
  }, [shouldSave, survival, itemMode, variant, modeId, total, bestSurvival]);
  const survivalRound = survival && state.phase !== "ready" && state.phase !== "over" ? survivalRounds(state.results)[state.round - 1] : undefined;
  useEffect(() => { if (dailyOver) saveDailyBest(dailyOver, scoreHundredths(total)); }, [dailyOver, total]);
  const best = state.records[variant][modeId];
  const bestLabel = (survival ? bestSurvival : best) && `${formatPoints(survival ? bestSurvival!.points : best!.total)}점`;
  const legacy = !illusion && !survival && state.legacy[modeId];
  const start = () => {
    if (soundEnabled) audio.unlock();
    dispatch({ type: "start", target: makeTarget(state.mode) });
  };
  const chooseSurvival = (next: boolean) => {
    saveSurvivalEnabled(next);
    dispatch({ type: "survival", survival: next });
  };
  const used = state.phase === "reproduce" ? state.used : undefined;
  const multiplier = survivalRound ? pointMultiplier(survivalRound, used?.id) : 1;
  const spendItem = (index: number) => {
    if (state.phase !== "reproduce") return;
    if (soundEnabled) audio.unlock();
    const id = state.items[index]!;
    audio.playItem(id);
    if (id === "afterimage") setReplaying(true);
    dispatch({ type: "use", index, rolls: [Math.random(), Math.random()], target: makeTarget(state.mode, state.target) });
  };
  const playing = state.phase !== "ready" && state.phase !== "over";
  useEffect(() => {
    if (!playing) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [playing]);
  const survivalBoard: Board = { kind: "survival", mode: modeId, variant, items: itemMode };
  const board: Board | undefined = state.daily ? (rankableDay(state.daily.day) ? { kind: "daily", day: state.daily.day } : undefined)
    : survival && total > 0 ? survivalBoard : undefined;
  const gameTitle = state.daily ? dailyTitle : itemMode ? "아이템전" : survival ? "서바이벌" : "색을 기억하다";
  const graded = state.phase === "ready" ? [] : state.phase === "evaluate" ? state.results.slice(0, -1) : state.results;
  const earned = survival ? survivalScore(graded).points : sum(graded);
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
          {state.phase === "over" ? <div className="cm-mast cm-mast-spacer" aria-hidden="true" /> : state.phase !== "ready" && state.phase !== "evaluate" && (
            <header className="cm-mast" data-screen-entry={phase === "memory" ? "" : undefined}>
              <LiveScore title={gameTitle} points={earned} />
              <div>{illusion && <span className="cm-illusion-tag">착시 모드</span>}<span lang="en">{mode.name}</span>{survivalRound && <span className="cm-threshold">기준 {survivalRound.threshold}{multiplier > 1 && <b aria-label={`점수 ${multiplier}배`}>×{multiplier}</b>}</span>}{survival
                ? <span className="cm-round-number" key={state.round} aria-label={`라운드 ${state.round}`}>{ordinal(state.round)}</span>
                : <span className="cm-round-number" key={state.round} aria-label={`라운드 ${state.round} / ${ROUND_COUNT}`}>{ordinal(state.round)} / {ordinal(ROUND_COUNT)}</span>}</div>
            </header>
          )}
          {state.phase === "ready" ? (
            <div className="cm-ready">
              <div className="cm-front-title">
                <h1 id="game-title">색을<br />기억하다</h1>
                <p>잠깐 본 색을, 기억만으로 재현하세요.</p>
                <DailyEntry onStart={daily => {
                  if (soundEnabled) audio.unlock();
                  dispatch({ type: "start", daily, target: dailyPalette(daily.day)[0]! });
                }} />
              </div>
              <div className="cm-setup">
                <fieldset className="cm-formats" aria-describedby="format-hint">
                  <legend className="sr-only">진행 방식</legend>
                  <div>
                    {[false, true].map(value => (
                      <label key={String(value)}>
                        <input type="radio" className="sr-only" name="format" checked={survival === value} onChange={() => chooseSurvival(value)} />
                        {value ? "서바이벌" : `${ROUND_COUNT}라운드`}
                      </label>
                    ))}
                  </div>
                  <p id="format-hint">{survival ? "기준에 못 미치면 끝나요. 잘할수록 더 빨리 어려워지고 점수도 배로 쌓여요." : "다섯 색의 점수를 모두 더해요."}</p>
                </fieldset>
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
                {survival && (
                  <button className="cm-illusion-switch" type="button" role="switch" aria-checked={itemMode} aria-label="아이템전" aria-describedby="items-hint"
                    onClick={() => {
                      saveItemsEnabled(!itemMode);
                      dispatch({ type: "items", itemMode: !itemMode });
                    }}>
                    <span><strong>아이템전</strong><small id="items-hint">{itemRule(modeId)}.</small></span>
                    <span className="cm-illusion-toggle" aria-hidden="true"><span>{itemMode ? "켜짐" : "꺼짐"}</span><i /></span>
                  </button>
                )}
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
                    <p className="cm-record">{survival ? `${illusion ? "착시 " : ""}${itemMode ? "아이템전" : "서바이벌"} 최고 기록` : illusion ? "착시 최고 기록" : "최고 기록"} <strong>{bestLabel || "—"}</strong></p>
                    {legacy && <p className="cm-record cm-legacy">이전 채점 기록 <strong>{formatPoints(legacy.points / 10)}점</strong></p>}
                  </div>
                  <button className="cm-action" onClick={start}>게임 시작</button>
                </div>
                <RankingEntry nickname={nickname} onNickname={changeNickname} onOpen={() => setOpenBoard(survival ? survivalBoard : { kind: "daily", day: dailyDay() })} />
                <div className="cm-preferences">{soundControl}{motionControl}</div>
              </div>
            </div>
          ) : (
            <>
              {state.phase === "memory" && <MemoryStage key={state.round} target={state.target} duration={survivalRound?.exposureMs ?? exposureMs(state.round)} onDone={memorized} covered={!!incoming}
                surround={illusion ? illusionSurround(state.round, "memory") : undefined} />}
              {state.phase === "reproduce" && (
                <>
                  <div className="cm-stage-head"><h1 id="game-title">기억한 색을 맞추세요</h1><p>시간 제한 없음</p></div>
                  {replaying && used?.id === "afterimage"
                    ? <GameSample kind="target" color={state.target} surround={illusion ? illusionSurround(state.round, "memory") : undefined} />
                    : <GameSample kind="guess" color={state.guess} surround={illusion ? illusionSurround(state.round, "reproduce") : undefined} />}
                  {itemMode && <ItemTray key={state.round} mode={modeId} items={state.items} used={used} onUse={spendItem} />}
                  <div className="cm-play-actions" inert={replaying}>
                    <div className="cm-controls" role="group" aria-label="색상 조절">
                      {mode.channels.map(channel => <Slider key={channel} channel={channel} color={state.guess} effect={used} onChange={changeChannel} />)}
                    </div>
                    <button className="cm-action" onClick={() => {
                      if (soundEnabled) audio.unlock();
                      dispatch({ type: "submit", rolled: itemMode ? rollItems(state.mode) : [] });
                    }}>색 제출</button>
                  </div>
                  <div className="cm-preferences">{soundControl}{motionControl}</div>
                </>
              )}
              {state.phase === "evaluate" && (
                <ColorResult title={gameTitle} earned={earned} result={state.results[state.results.length - 1]!} mode={state.mode}
                   round={state.round} illusion={illusion} survival={survivalRound} reduced={reduced} audio={audio} soundControl={soundControl} blocked={state.offer.length > 0}
                  reward={itemMode && <ItemReward offer={state.offer} gained={state.gained} items={state.items} audio={audio}
                    onTake={(id, replace) => dispatch({ type: "take", id, replace })} onDecline={() => dispatch({ type: "decline" })} />} onComplete={revealed}
                  onContinue={() => dispatch({ type: "continue", target: !survival && state.round === ROUND_COUNT ? undefined
                    : state.daily ? dailyPalette(state.daily.day)[state.round] : makeTarget(state.mode, state.target) })} />
              )}
              {state.phase === "over" && (
                <div className="cm-over">
                  <div className="cm-accuracy">
                     <h1 id="game-title">{state.daily ? `${dailyTitle} 총점` : survival ? `${illusion ? "착시 " : ""}${itemMode ? "아이템전" : "서바이벌"}` : illusion ? "착시 모드 총점" : "총점"}</h1>
                     <div className="cm-total"><strong data-total>{formatPoints(total)}</strong><span>{survival ? "점" : `/${MAX_TOTAL}`}</span></div>
                     {survival && <p className="cm-survival-best">{survivalScore(state.results).rounds}라운드 통과 · {state.newRecord ? "새 최고 기록이에요" : bestSurvival ? `최고 기록 ${formatPoints(bestSurvival.points)}점` : "첫 라운드를 넘기면 기록이 남아요"}</p>}
                  </div>
                  {survival && (
                    <div className="cm-over-actions">
                      <button className="cm-action cm-action--solid" onClick={start}>바로 다시 도전</button>
                      <button className="cm-action" onClick={() => dispatch({ type: "reset" })}>시작 화면으로</button>
                    </div>
                  )}
                   {state.daily && <time className="cm-daily-result-date" dateTime={state.daily.day}>{formatDailyDay(state.daily.day)}</time>}
                   {board && <RankingSubmit board={board} moves={state.results.map(({ target, guess, item }) => ({ target, guess, item }))}
                     nickname={nickname} onNickname={changeNickname} onOpen={() => setOpenBoard(board)} />}
                   <RoundRecaps results={state.results} mode={state.mode} illusion={illusion} survival={survival} />
                   {!survival && <button className="cm-action" onClick={() => dispatch({ type: "reset" })}>{state.daily ? "시작 화면으로" : "다시 플레이"}</button>}
                </div>
              )}
            </>
          )}
          </div>
        </main>
      </div>
      {openBoard && <RankingDialog initial={openBoard} onClose={() => setOpenBoard(undefined)} />}
    </div>
  );
}
