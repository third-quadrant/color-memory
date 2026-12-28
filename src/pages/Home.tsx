// @refresh reset
// A live edit restarts the game: a kept session may not have the fields new code expects.
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { dailyDay, dailyPalette, formatDailyDay, parseDaily, playedOnTime, saveDailyBest, saveDailyDay, scoreHundredths, type Daily } from "../lib/color-daily";
import {
  MAX_TOTAL, MODES, ROUND_COUNT, TIMING, exposureMs, formatPoints,
  initialGuess, makeTarget, type Channel, type Hsl, type ModeId,
} from "../lib/color-game";
import {
  AFTERIMAGE_MS, ITEMS, canUseItem, itemEffect, itemRule, readItemsEnabled, rollItems, saveItemsEnabled, type ItemEffect, type ItemId,
} from "../lib/color-items";
import { illusionSurround, readVariant, saveVariant, type Variant } from "../lib/color-illusion";
import { playScreenMotion, playTimeline } from "../lib/color-motion";
import { readGameRecords, readLegacyRecords, writeGameRecord, type LegacyRecords, type Records } from "../lib/color-records";
import {
  isExposed, itemOffers, nextRoundCases, pointMultiplier, readSurvivalEnabled, readSurvivalRecords, saveSurvivalEnabled, shownAccuracy, survivalRounds, survivalScore, survives, writeSurvivalRecord,
  type SurvivalRecords,
} from "../lib/color-survival";
import { rankableDay, type Board } from "../lib/color-ranking";
import { recordGame } from "../lib/account-client";
import { saveNickname, useNickname } from "../lib/ranking-client";
import { roomFromSearch } from "../lib/room-client";
import { closerColor, evaluateColor } from "../lib/perceptual-color";
import { DailyEntry, DailyStreak, dailyTitle } from "./ColorDaily";
import { isHelper, type HandId } from "../lib/color-room";
import { ItemsUsed, unusable } from "./ColorItems";
import { Choices, RankingDialog, RankingEntry, RankingSubmit, modeNames } from "./ColorRanking";
import ColorResult, { LiveScore, RoundRecaps, type Result } from "./ColorResult";
import ColorRoom, { RoomEntry } from "./ColorRoom";
import { AccountButton, AccountDialog } from "./Account";
import { AwardReveal } from "./Awards";
import ItemDock from "./ItemDock";
import StageFrame, { castItem } from "./StageFrame";
import { NextRound, RoundIntro } from "./RoundBriefing";
import { AfterimageVeil, Diptych, GameSample, Slider, Switch, useGamePreferences } from "./ColorStage";
import "./color-memory.css";
import "./item-cards.css";

type Session = { mode: ModeId; variant: Variant; survival: boolean; itemMode: boolean; survivalRecords: SurvivalRecords; itemRecords: SurvivalRecords; daily?: Daily & { previousMode: ModeId }; records: Record<Variant, Records>; legacy: LegacyRecords };
type Play = Session & { round: number; target: Hsl; guess: Hsl; results: Result[]; items: ItemId[]; used: ItemEffect[]; other?: Hsl; side: 0 | 1 };
type State = (Session & { phase: "ready" }) | (Play & { phase: "intro" | "memory" | "reproduce" }) | (Play & { phase: "evaluate"; revealed: boolean; offer: ItemId[] })
  | (Session & { phase: "over"; results: Result[]; newRecord: boolean });
type Action = { type: "select"; mode: ModeId } | { type: "variant"; variant: Variant } | { type: "survival"; survival: boolean } | { type: "items"; itemMode: boolean } | { type: "start"; daily?: Daily; target: Hsl } | { type: "continue"; target?: Hsl }
  | { type: "introduced" | "memorized" | "switch" | "revealed" | "decline" | "reset" } | { type: "submit"; rolled: ItemId[] }
  | { type: "use"; id: ItemId; rolls: [number, number]; target: Hsl } | { type: "take"; id: ItemId } | { type: "adjust"; channel: Channel; value: number };
const holdsHand = (state: State): state is State & { phase: "reproduce" | "evaluate" } => state.phase === "reproduce" || state.phase === "evaluate";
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
        ...session(state), mode, daily: action.daily && { ...action.daily, previousMode: state.mode }, phase: "intro",
        round: 1, target: action.target, guess: initialGuess(mode, action.target), results: [], items: [], used: [], side: 0,
      };
    }
    case "introduced":
      return state.phase === "intro" ? { ...state, phase: "memory" } : state;
    case "memorized":
      return state.phase === "memory" ? { ...state, phase: "reproduce" } : state;
    case "adjust":
      return state.phase === "reproduce" ? { ...state, guess: { ...state.guess, [action.channel]: action.value } } : state;
    case "switch":
      return state.phase === "reproduce" && state.other ? { ...state, guess: state.other, other: state.guess, side: state.side ? 0 : 1 } : state;
    case "use": {
      const { id } = action;
      if (state.phase !== "reproduce" || !isItems(state) || !state.items.includes(id) || !canUseItem(id, state.mode, state.used)) return state;
      const items = state.items.filter((_, index) => index !== state.items.indexOf(id));
      const result = evaluateColor(state.mode, state.target, state.guess);
      if (id === "blank") return {
        ...state, phase: "intro", items, used: [], other: undefined, side: 0, round: state.round + 1, results: [...state.results, { ...result, items: [...state.used.map(effect => effect.id), id] }],
        target: action.target, guess: initialGuess(state.mode, action.target),
      };
      return { ...state, items, other: id === "diptych" ? state.guess : state.other, used: [...state.used, itemEffect(id, { mode: state.mode, target: state.target, guess: state.guess, accuracy: shownAccuracy(result), rolls: action.rolls, used: state.used })] };
    }
    case "submit": {
      if (state.phase !== "reproduce") return state;
      const { best, rest } = closerColor(state.mode, state.target, state.guess, state.other);
      const result: Result = { ...best, rest, items: state.used.map(effect => effect.id) };
      const results = [...state.results, result];
      const size = isItems(state) ? itemOffers(state.mode, results).at(-1)! : 0;
      return { ...state, phase: "evaluate", revealed: false, results, offer: action.rolled.slice(0, size) };
    }
    case "revealed":
      return state.phase === "evaluate" ? { ...state, revealed: true } : state;
    case "take":
      return state.phase === "evaluate" && state.revealed && state.offer.includes(action.id) ? { ...state, items: [...state.items, action.id], offer: [] } : state;
    case "decline":
      return state.phase === "evaluate" && state.revealed ? { ...state, offer: [] } : state;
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
      return action.target ? { ...state, phase: "intro", round: state.round + 1, target: action.target, guess: initialGuess(state.mode, action.target), used: [], other: undefined, side: 0 } : state;
    }
    case "reset":
      return state.phase === "over" ? { ...session(state), phase: "ready", mode: state.daily?.previousMode ?? state.mode, daily: undefined } : state;
  }
}

function screenReducer(screen: Screen, action: ScreenAction): Screen {
  if (action.type === "commit") return screen.incoming ? { current: screen.incoming, entering: true } : screen;
  if (action.type === "entered") return screen.entering ? { current: screen.current } : screen;
  if (screen.incoming || (screen.entering && action.type !== "revealed" && action.type !== "introduced")) return screen;
  const next = reducer(screen.current, action);
  if (next === screen.current) return screen;
  return next.phase === screen.current.phase ? { ...screen, current: next } : { current: screen.current, incoming: next };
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

export default function Home() {
  const code = roomFromSearch(useLocation().search);
  return code ? <ColorRoom key={code} code={code} /> : <SoloGame />;
}

function SoloGame() {
  const [{ current: state, incoming, entering }, dispatch] = useReducer(screenReducer, undefined, init);
  const mode = MODES.find(item => item.id === state.mode)!;
  const phase = state.phase;
  const illusion = state.variant === "illusion" && !state.daily;
  const survival = isSurvival(state);
  const itemMode = isItems(state);
  const [replaying, setReplaying] = useState(false);
  const [veiled, setVeiled] = useState(false);
  const [wiping, setWiping] = useState(false);
  const { audio, soundEnabled, reduced, soundControl, motionControl } = useGamePreferences();
  const nickname = useNickname();
  const [accountOpen, setAccountOpen] = useState(false);
  const [openBoard, setOpenBoard] = useState<Board>();
  const { search } = useLocation();
  const invited = !!parseDaily(search);
  const play = new URLSearchParams(search).get("play");
  // A shared daily link goes straight to the challenge it carries.
  const menu = invited || play === "single" ? "single" : play === "multi" ? "multi" : undefined;
  const [dailyPicked, setDailyPicked] = useState(invited);
  const format = dailyPicked ? "daily" : state.survival ? "survival" : "rounds";
  const main = useRef<HTMLElement>(null);
  const screenElement = useRef<HTMLDivElement>(null);
  const lastPhase = useRef(phase);
  const introduced = useCallback(() => dispatch({ type: "introduced" }), []);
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

  const lastMenu = useRef(menu);
  useLayoutEffect(() => {
    if (lastMenu.current === menu) return;
    lastMenu.current = menu;
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [menu]);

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
  useEffect(() => { if (dailyOver) { saveDailyDay(dailyOver); saveDailyBest(dailyOver, scoreHundredths(total)); } }, [dailyOver, total]);
  const finished = state.phase === "over" ? state.results : undefined;
  useEffect(() => {
    if (!finished) return;
    const moves = finished.map(({ target, guess, items }) => ({ target, guess, items }));
    recordGame({ id: crypto.randomUUID(), at: Date.now(), mode: modeId, variant: dailyOver ? "standard" : variant, moves, ...(dailyOver ? { kind: "daily", day: dailyOver } : survival ? { kind: "survival", items: itemMode } : { kind: "rounds" }) });
    // One finished game is one list of results.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);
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
  const used = state.phase === "reproduce" ? state.used : [];
  const multiplier = survivalRound ? pointMultiplier(survivalRound, used.map(effect => effect.id)) : 1;
  const spendItem = (id: ItemId, from: HTMLElement) => {
    if (soundEnabled) audio.unlock();
    const use = () => dispatch({ type: "use", id, rolls: [Math.random(), Math.random()], target: makeTarget(state.mode, state.phase === "reproduce" ? state.target : undefined) });
    if (id === "blank" && !reduced) {
      // The next round waits behind the pane, so nothing here may change until it covers the screen.
      setWiping(true);
      castItem({ id, from, use: used.length, audio, still: reduced, onCover: () => { setWiping(false); use(); } });
      return;
    }
    castItem({ id, from, use: used.length, audio, still: reduced });
    if (id === "afterimage") setVeiled(true);
    use();
  };
  const whyNot = (id: HandId) => isHelper(id) ? unusable(id, state.mode, used) : undefined;
  const playing = state.phase !== "ready" && state.phase !== "over";
  const usedIds = used.map(effect => effect.id);
  const nextRound = !survivalRound || (state.phase !== "reproduce" && state.phase !== "evaluate") ? undefined
    : state.phase === "reproduce" ? <NextRound round={state.round + 1} cases={() => nextRoundCases(state.results, usedIds)}
      lit={usedIds.includes("exposure")} skipped={state.items.includes("blank") && canUseItem("blank", state.mode, used) ? () => nextRoundCases(state.results, [...usedIds, "blank"])[0]!.next : undefined} />
    : survives(state.results.at(-1)!, survivalRound) ? <NextRound round={state.round + 1} cases={() => [{ from: 0, to: 100, next: survivalRounds(state.results).at(-1) }]} /> : undefined;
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
  const reproduceSurround = illusion && state.phase === "reproduce" ? illusionSurround(state.round, "reproduce") : undefined;
  const sample = state.phase !== "reproduce" ? undefined : state.other
    ? <Diptych color={state.guess} other={state.other} side={state.side} surround={reproduceSurround} onSwitch={() => dispatch({ type: "switch" })} />
    : <GameSample kind="guess" color={state.guess} surround={reproduceSurround} />;
  const earned = survival ? survivalScore(graded).points : sum(graded);
  return (
    <div className="cm-app" data-hand={itemMode && playing || undefined} data-effects={reduced ? "off" : "on"}>
      <a className="cm-skip" href="#game">게임으로 바로 가기</a>
      <div className="cm-shell">
        <main id="game" ref={main} tabIndex={-1} data-stage={phase} aria-labelledby={incoming ? undefined : "game-title"}>
          <div ref={screenElement} key={phase} className="cm-screen" data-transition={incoming ? "exit" : entering ? "enter" : "idle"} data-screen={phase} inert={!!incoming || (entering && phase !== "intro" && phase !== "memory" && phase !== "evaluate")}>
          {state.phase === "over" ? <div className="cm-mast cm-mast-spacer" aria-hidden="true" /> : state.phase !== "ready" && state.phase !== "evaluate" && (
            <header className="cm-mast" data-screen-entry={phase === "memory" ? "" : undefined}>
              <LiveScore title={gameTitle} points={earned} />
              <div>{illusion && <span className="cm-illusion-tag">착시 모드</span>}<span lang="en">{mode.name}</span>{phase !== "intro" && <>{survivalRound && <span className="cm-threshold">{survivalRound.threshold}점 컷{multiplier > 1 && <b aria-label={`점수 ${multiplier}배`}>×{multiplier}</b>}</span>}{survival
                ? <span className="cm-round-number" key={state.round} aria-label={`라운드 ${state.round}`}>{ordinal(state.round)}</span>
                : <span className="cm-round-number" key={state.round} aria-label={`라운드 ${state.round} / ${ROUND_COUNT}`}>{ordinal(state.round)} / {ordinal(ROUND_COUNT)}</span>}</>}</div>
            </header>
          )}
          {state.phase === "ready" ? (
            <>
            <AccountButton onOpen={() => setAccountOpen(true)} />
            <div className="cm-ready" key={menu ?? "main"} data-menu={menu}>
              {!menu ? <>
                <div className="cm-front-title">
                  <h1 id="game-title">색을<br />기억하다</h1>
                  <p>잠깐 본 색을, 기억만으로 재현하세요.</p>
                </div>
                <nav className="cm-doors" aria-label="플레이 방식">
                  <Link className="cm-door" to={{ search: "?play=single" }}><strong>싱글</strong><small>혼자 기록에 도전해요</small></Link>
                  <Link className="cm-door" to={{ search: "?play=multi" }}><strong>멀티</strong><small>친구나 봇과 겨뤄요</small></Link>
                </nav>
              </> : <>
                <div className="cm-front-title">
                  <Link className="cm-daily-text-button" to={{ search: "" }}>처음으로</Link>
                  <h1 id="game-title">{menu === "single" ? "싱글" : "멀티"}</h1>
                </div>
                {menu === "multi" ? <RoomEntry mode={modeId} variant={variant} /> : (
                  <div className="cm-setup">
                    <Choices label="진행 방식" value={format} onChange={next => {
                      setDailyPicked(next === "daily");
                      if (next !== "daily") chooseSurvival(next === "survival");
                    }} options={[["rounds", `${ROUND_COUNT}라운드`], ["survival", "서바이벌"], ["daily", dailyTitle]]} />
                    {format === "daily" ? <DailyEntry onStart={daily => {
                      if (soundEnabled) audio.unlock();
                      dispatch({ type: "start", daily, target: dailyPalette(daily.day)[0]! });
                    }} /> : <>
                      <p className="cm-format-hint">{survival ? "기준에 못 미치면 끝나요. 잘할수록 더 빨리 어려워지고 점수도 배로 쌓여요." : "다섯 색의 점수를 모두 더해요."}</p>
                      <Choices label="모드" value={modeId} onChange={mode => dispatch({ type: "select", mode })} options={MODES.map(item => [item.id, modeNames[item.id]] as const)} />
                      <p className="cm-format-hint">{mode.description}</p>
                      {survival && <Switch name="아이템전" hint={`${itemRule(modeId)}.`} on={itemMode} onChange={next => {
                        saveItemsEnabled(next);
                        dispatch({ type: "items", itemMode: next });
                      }} />}
                      <Switch name="착시 모드" hint="기억할 때와 맞출 때 배경이 달라져요." on={illusion} onChange={next => {
                        const variant = next ? "illusion" : "standard";
                        saveVariant(variant);
                        dispatch({ type: "variant", variant });
                      }} />
                      <div className="cm-ready-actions">
                        <div className="cm-records">
                          <p className="cm-record">최고 기록 <strong>{bestLabel || "—"}</strong></p>
                          {legacy && <p className="cm-record cm-legacy">이전 채점 기록 <strong>{formatPoints(legacy.points / 10)}점</strong></p>}
                        </div>
                        <button className="cm-action cm-action--solid" onClick={start}>게임 시작</button>
                      </div>
                    </>}
                    <RankingEntry nickname={nickname} onNickname={saveNickname} onOpen={() => setOpenBoard(format === "survival" ? survivalBoard : { kind: "daily", day: dailyDay() })} />
                  </div>
                )}
              </>}
              <div className="cm-preferences">{soundControl}{motionControl}</div>
            </div>
            </>
          ) : (
            <>
              {state.phase === "intro" && <RoundIntro round={state.round} exposureMs={survivalRound?.exposureMs ?? exposureMs(state.round)} factor={survivalRound && isExposed(survivalRound) ? 2 : 1}
                survival={survivalRound} leaving={!!incoming} onDone={introduced} />}
              {state.phase === "memory" && <MemoryStage key={state.round} target={state.target} duration={survivalRound?.exposureMs ?? exposureMs(state.round)} onDone={memorized} covered={!!incoming}
                surround={illusion ? illusionSurround(state.round, "memory") : undefined} />}
              {state.phase === "reproduce" && (
                <>
                  <div className="cm-stage-head"><h1 id="game-title">기억한 색을 맞추세요</h1><div className="cm-stage-aside"><p>시간 제한 없음</p>{nextRound}</div></div>
                  <StageFrame used={used} name={nickname} signable={itemMode} color={state.guess}>
                    {replaying && used.some(effect => effect.id === "afterimage")
                      ? <GameSample kind="target" color={state.target} surround={illusion ? illusionSurround(state.round, "memory") : undefined} />
                      : veiled ? <AfterimageVeil surround={reproduceSurround} onLook={() => { audio.playItem("afterimage"); setVeiled(false); setReplaying(true); }}>{sample}</AfterimageVeil> : sample}
                  </StageFrame>
                  {used.length > 0 && <ItemsUsed used={used} info={id => ITEMS[id]} />}
                  <div className="cm-play-actions" inert={replaying || veiled || wiping} data-veiled={veiled || undefined}>
                    <div className="cm-controls" role="group" aria-label="색상 조절">
                      {mode.channels.map(channel => <Slider key={channel} channel={channel} color={state.guess} effects={used} onChange={changeChannel} />)}
                    </div>
                    <button className="cm-action" data-moves-on onClick={() => {
                      if (soundEnabled) audio.unlock();
                      dispatch({ type: "submit", rolled: itemMode ? rollItems(state.mode) : [] });
                    }}>색 제출</button>
                  </div>
                  <div className="cm-preferences">{soundControl}{motionControl}</div>
                </>
              )}
              {state.phase === "evaluate" && (
                <ColorResult title={gameTitle} earned={earned} result={state.results[state.results.length - 1]!} mode={state.mode}
                   round={state.round} illusion={illusion} survival={survivalRound} reduced={reduced} audio={audio} soundControl={soundControl} blocked={state.offer.length > 0} nextInfo={nextRound} onComplete={revealed}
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
                   {state.daily && playedOnTime(state.daily.day) && <DailyStreak today={state.daily.day} finished animate={!reduced} />}
                   {board && <RankingSubmit board={board} moves={state.results.map(({ target, guess, items }) => ({ target, guess, items }))}
                     nickname={nickname} onNickname={saveNickname} onOpen={() => setOpenBoard(board)} />}
                   <RoundRecaps results={state.results} mode={state.mode} illusion={illusion} survival={survival} />
                   {!survival && <button className="cm-action" onClick={() => dispatch({ type: "reset" })}>{state.daily ? "시작 화면으로" : "다시 플레이"}</button>}
                </div>
              )}
            </>
          )}
          </div>
        </main>
      </div>
      {itemMode && holdsHand(state) && (!incoming || holdsHand(incoming)) && <ItemDock items={wiping ? state.items.filter((_, index) => index !== state.items.indexOf("blank")) : state.items} offer={state.phase === "evaluate" && state.revealed ? state.offer : undefined} info={id => ITEMS[id as ItemId]} still={reduced} audio={audio}
        isOff={state.phase === "reproduce" ? whyNot : undefined} actions={state.phase === "reproduce" ? (id, close) => veiled ? <p>잔상을 먼저 눌러서 봐 주세요</p> : whyNot(id) ? <p>{whyNot(id)}</p>
          : <button type="button" className="cm-action" disabled={replaying || wiping || !!incoming} onClick={event => { if (isHelper(id)) spendItem(id, event.currentTarget); close(); }}>쓰기</button> : undefined}
        aside={nextRound} onTake={id => { if (isHelper(id)) dispatch({ type: "take", id }); }} onDecline={() => dispatch({ type: "decline" })} />}
      {accountOpen && <AccountDialog still={reduced} onClose={() => setAccountOpen(false)} />}
      <AwardReveal hold={playing || accountOpen || !!incoming} still={reduced} audio={audio} />
      {openBoard && <RankingDialog initial={openBoard} onClose={() => setOpenBoard(undefined)} />}
    </div>
  );
}
