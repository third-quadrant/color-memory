import { useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type { ColorAudio } from "../lib/color-audio";
import { BOT_LEVELS, BOT_LEVEL_IDS, BOT_NAMES, type BotLevel } from "../lib/color-bot";
import { MODES, ROUND_COUNT, formatPoints, initialGuess, type Channel, type Hsl, type ModeId } from "../lib/color-game";
import { illusionSurround, type Variant } from "../lib/color-illusion";
import { AFTERIMAGE_MS, ITEM_SCORE, itemEffect, signatureMissed, type ItemEffect, type ItemId } from "../lib/color-items";
import { RUSH_MS, playTimeline, scoreRevealProgress } from "../lib/color-motion";
import { recordGame } from "../lib/account-client";
import { cleanNickname } from "../lib/color-ranking";
import {
  ATTACKS, FRESCO_MOVES, LAST_ROUND, MAX_ATTACKS, MAX_PLAYERS, ROOM_PAIR_SCORE, handItem, isAttack, isHelper, parseRoomCode, roomBoost, roomExposure, standings,
  type AttackId, type HandId, type RoomAttack, type RoomGuess, type RoomSettings, type RoomState,
} from "../lib/color-room";
import { shownAccuracy } from "../lib/color-survival";
import { evaluateColor, highestMilestone, renderedRgb, rgbCss } from "../lib/perceptual-color";
import { createRoom, leaveRoom, readRoomName, roomLink, saveRoomName, useRoom, type RoomLink } from "../lib/room-client";
import { CopyLink } from "./ColorDaily";
import { ItemIcon, ItemsUsed, unusable } from "./ColorItems";
import { Choices, failure, modeNames } from "./ColorRanking";
import { LiveScore } from "./ColorResult";
import { AwardReveal } from "./Awards";
import ItemDock from "./ItemDock";
import StageFrame, { castItem } from "./StageFrame";
import { Multiplier } from "./ScoreBoost";
import { RoundFacts } from "./RoundBriefing";
import { AfterimageVeil, Diptych, GameSample, Slider, Switch, useGamePreferences } from "./ColorStage";
import "./color-room.css";

const ITEM_RULE = `${ITEM_SCORE}점 이상이거나 꼴찌면 1개, ${ROOM_PAIR_SCORE}점 이상이면 2개 중 하나를 골라 얻어요`;
const REVEAL_COUNT_MS = 2400;
const ordinal = (value: number) => String(value).padStart(2, "0");
const css = (color: Hsl) => rgbCss(renderedRgb(color));
const nameOf = (state: RoomState, seat: number) => state.players.find(player => player.seat === seat)?.name ?? "나간 사람";
const isBot = (state: RoomState, seat: number) => state.players.some(player => player.seat === seat && player.bot);
/** The hand without cards already played, until the room answers with the hand it has left. */
const handAfter = (hand: readonly HandId[], played?: { items: readonly HandId[]; held: number }) =>
  played?.held === hand.length ? played.items.reduce<readonly HandId[]>((cards, id) => cards.filter((_, index) => index !== cards.indexOf(id)), hand) : hand;
// What an item made of the points: 0 for a signature that fell short.
const boostOf = ({ items, shown }: RoomGuess) => roomBoost(items) === 1 && !signatureMissed(shown, items) ? undefined
  : { kind: items.includes("signature") ? "signature" as const : "gilding" as const, factor: signatureMissed(shown, items) ? 0 : roomBoost(items) };

export function RoomEntry({ mode, variant }: { mode: ModeId; variant: Variant }) {
  const navigate = useNavigate();
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const enter = (code: string) => navigate({ search: `?room=${code}` });
  const create = async (bots: readonly BotLevel[] = []) => {
    setBusy(true);
    setError("");
    try {
      // Alone with bots there is nobody to introduce yourself to twice.
      const { code } = await createRoom({ mode, variant, items: true, bots, name: bots.length ? cleanNickname(readRoomName()) : undefined });
      enter(code);
    }
    catch (reason) { setError(failure(reason)); setBusy(false); }
  };
  const join = (event: FormEvent) => {
    event.preventDefault();
    const code = parseRoomCode(value);
    if (code) enter(code);
    else setError("코드는 영문과 숫자 5자리예요");
  };
  return (
    <section className="cm-doors cr-entry" aria-label="멀티 시작">
      <button type="button" className="cm-door" disabled={busy} onClick={() => create()}><strong>방 만들기</strong><small>링크를 보내 {MAX_PLAYERS}명까지 모여요</small></button>
      <button type="button" className="cm-door" disabled={busy} onClick={() => create(BOT_LEVEL_IDS)}><strong>봇과 하기</strong><small>봇 {BOT_LEVEL_IDS.length}명이 있는 방에서 시작해요</small></button>
      <form onSubmit={join} noValidate>
        <label htmlFor={id}>받은 코드로 들어가기</label>
        <div>
          <input id={id} name="room" placeholder="5자리 코드" value={value} maxLength={5} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            aria-invalid={!!error} aria-describedby={`${id}-note`} onChange={event => { setValue(event.currentTarget.value.toUpperCase()); setError(""); }} />
          <button className="cm-action">들어가기</button>
        </div>
      </form>
      <p id={`${id}-note`} role="status" className="cr-error">{error}</p>
    </section>
  );
}

function Remaining({ until, clock, tenths, label, onSecond }: { until: number; clock: () => number; tenths?: boolean; label: string; onSecond?: (left: number) => void }) {
  const read = () => Math.max(0, Math.ceil((until - clock()) / (tenths ? 100 : 1000)));
  const [left, setLeft] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setLeft(read()), tenths ? 50 : 100);
    return () => clearInterval(timer);
  });
  const heard = useRef(onSecond);
  heard.current = onSecond;
  useEffect(() => { if (!tenths) heard.current?.(left); }, [left, tenths]);
  return <div className="cm-timer" role="timer" aria-label={label}>{tenths ? (left / 10).toFixed(1) : left}</div>;
}

/** Renders again whenever the room's clock passes one of these times. */
function useMoments(clock: () => number, moments: readonly number[]) {
  const [count, again] = useReducer((value: number) => value + 1, 0);
  const now = clock();
  const next = moments.find(moment => moment > now);
  useEffect(() => {
    if (next === undefined) return;
    const timer = setTimeout(again, Math.max(0, next - clock()) + 4);
    return () => clearTimeout(timer);
  }, [next, clock, count]);
  return now;
}

function Join({ room, state, code }: { room: RoomLink; state: RoomState; code: string }) {
  const id = useId();
  const [name, setName] = useState(readRoomName);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const here = state.players.filter(player => player.present && !player.bot);
  const bots = state.players.filter(player => player.bot).length;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = cleanNickname(name);
    if (!cleaned) { setError("이름은 2~10자의 글자와 숫자로 적어 주세요"); return; }
    setBusy(true);
    saveRoomName(cleaned);
    const sent = await room.send("join", { name: cleaned });
    setBusy(false);
    if (sent.error) setError(sent.error);
  };
  return (
    <div className="cr-lobby">
      <div className="cr-title"><p>방 코드</p><h1 id="game-title" className="cr-code">{code}</h1><p>{here.length ? `${here.map(player => player.name).join(", ")} 님이 기다리고 있어요.` : bots ? `봇 ${bots}명이 기다리고 있어요.` : "아직 아무도 없어요. 먼저 들어가 기다려 주세요."}</p></div>
      <div>
        {state.status === "playing" ? <p role="status">지금 게임 중이에요. {ordinal(state.round)} / {ordinal(ROUND_COUNT)} 라운드예요. 끝나면 바로 들어갈 수 있어요.</p> : (
          <form className="cm-nickname-form" onSubmit={submit} noValidate>
            <label htmlFor={id}>방에서 쓸 이름</label>
            <div>
              <input id={id} name="nickname" value={name} maxLength={20} autoComplete="off" spellCheck={false} aria-invalid={!!error} aria-describedby={`${id}-note`}
                onChange={event => { setName(event.currentTarget.value); setError(""); }} />
              <button className="cm-action" disabled={busy}>{busy ? "잠시만요" : "들어가기"}</button>
            </div>
            <p id={`${id}-note`} role="status" data-error={!!error || undefined}>{error}</p>
          </form>
        )}
      </div>
    </div>
  );
}

function Lobby({ room, state, me, controls }: { room: RoomLink; state: RoomState; me: number; controls: ReactNode }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Shows the host's choice at once; the room catches up on the next answer.
  const [draft, setDraft] = useState<RoomSettings>();
  const host = state.host === me;
  const { mode, variant, items } = draft ?? state;
  // Bots come and go on screen at once too, however many are still on their way.
  const [adding, setAdding] = useState<readonly { name: string; bot: BotLevel }[]>([]);
  const [removing, setRemoving] = useState<readonly number[]>([]);
  const sending = useRef<Promise<unknown>>(undefined);
  const players: { name: string; seat?: number; present: boolean; bot?: BotLevel }[] = [
    ...state.players.filter(player => !removing.includes(player.seat)),
    ...adding.filter(({ name }) => !state.players.some(player => player.name === name)).map(bot => ({ ...bot, present: true })),
  ];
  const here = players.filter(player => player.present);
  const sendBot = async (action: string, body: unknown) => {
    setError("");
    const sent = room.send(action, body);
    sending.current = Promise.all([sending.current, sent]);
    const { error } = await sent;
    if (error) setError(error);
  };
  const addBot = async () => {
    const name = BOT_NAMES.filter(name => !players.some(player => player.name === name) && !state.players.some(player => player.name === name)).sort(() => Math.random() - .5)[0];
    if (!name) return;
    setAdding(list => [...list, { name, bot: level }]);
    await sendBot("bot", { level, name });
    setAdding(list => list.filter(bot => bot.name !== name));
  };
  const removeBot = async (seat: number) => {
    setRemoving(list => [...list, seat]);
    await sendBot("unbot", { seat });
    setRemoving(list => list.filter(other => other !== seat));
  };
  const change = async (next: Partial<RoomSettings>) => {
    const settings = { mode, variant, items, ...next };
    setDraft(settings);
    const sent = await room.send("settings", settings);
    setError(sent.error ?? "");
    setDraft(current => current === settings ? undefined : current);
  };
  const [level, setLevel] = useState<BotLevel>("normal");
  const run = async (action: string) => {
    setBusy(true);
    await sending.current;
    const sent = await room.send(action);
    setBusy(false);
    setError(sent.error ?? "");
  };
  const full = players.length >= MAX_PLAYERS;
  return (
    <div className="cr-lobby">
      <div className="cr-title">
        <p>방 코드</p>
        <h1 id="game-title" className="cr-code">{state.code}</h1>
        <CopyLink url={roomLink(window.location.href, state.code)} />
        <ol className="cr-players" aria-label="모인 사람">
          {[...players].sort((a, b) => Number(!!a.bot) - Number(!!b.bot)).map(player => (
            <li key={player.bot ? player.name : player.seat} data-away={!player.present || undefined}>
              <strong>{player.name}</strong>
              <span>{[player.seat === me && "나", player.seat === state.host && "방장", player.bot && `봇 · ${BOT_LEVELS[player.bot].name}`, !player.present && "자리 비움"].filter(Boolean).join(" · ")}
                {host && player.bot && <button type="button" className="cm-daily-text-button" aria-label={`${player.name} 봇 빼기`} disabled={busy || player.seat === undefined} onClick={() => removeBot(player.seat!)}>빼기</button>}</span>
            </li>
          ))}
        </ol>
        {host && <div className="cr-bots">
          <Choices label="봇 실력" value={level} onChange={setLevel} options={BOT_LEVEL_IDS.map(id => [id, BOT_LEVELS[id].name] as const)} />
          <button type="button" className="cm-action" disabled={busy || full} onClick={addBot}>봇 추가</button>
          <p>{full ? "자리가 다 찼어요. 사람이 들어오면 봇이 자리를 내줘요." : "빈자리는 그대로 두어도 돼요."}</p>
        </div>}
      </div>
      <div className="cr-settings">
        {host ? <>
          <Choices label="모드" value={mode} onChange={next => change({ mode: next })} options={MODES.map(item => [item.id, modeNames[item.id]] as const)} />
          <Switch name="방해 아이템" hint={`${ITEM_RULE}.`} on={items} onChange={next => change({ items: next })} />
          <Switch name="착시 모드" hint="기억할 때와 맞출 때 배경이 달라져요." on={variant === "illusion"} onChange={next => change({ variant: next ? "illusion" : "standard" })} />
        </> : <dl>
          <div><dt>모드</dt><dd>{modeNames[mode]}</dd></div>
          <div><dt>방해 아이템{items && <small>{ITEM_RULE}.</small>}</dt><dd>{items ? "켜짐" : "꺼짐"}</dd></div>
          <div><dt>착시 모드</dt><dd>{variant === "illusion" ? "켜짐" : "꺼짐"}</dd></div>
        </dl>}
        <div className="cr-start">
          <p role="status">{error || (here.length < 2 ? (host ? "사람이나 봇이 한 명 더 있으면 시작할 수 있어요." : "두 명 이상 모이면 시작할 수 있어요.") : host ? `${here.length}명이 모였어요.` : `${nameOf(state, state.host)} 님이 시작하면 바로 이어져요.`)}</p>
          {host && <button type="button" className="cm-action cm-action--solid" disabled={busy || here.length < 2} onClick={() => run("start")}>게임 시작</button>}
        </div>
        {controls}
      </div>
    </div>
  );
}

function Mast({ state, points }: { state: RoomState; points: number }) {
  return (
    <header className="cm-mast">
      <LiveScore title="멀티" points={points} />
      <div>{state.variant === "illusion" && <span className="cm-illusion-tag">착시 모드</span>}<span>{modeNames[state.mode]}</span>
        <span className="cm-round-number" aria-label={`라운드 ${state.round} / ${ROUND_COUNT}`}>{ordinal(state.round)} / {ordinal(ROUND_COUNT)}</span></div>
    </header>
  );
}

function Hindrances({ state, attacks }: { state: RoomState; attacks: readonly RoomAttack[] }) {
  return (
    <ul className="cr-hindrances" aria-label="받은 방해">
      {attacks.map(({ item, from, blocked }) => (
        <li key={item} data-blocked={blocked || undefined}><ItemIcon id={item} motion="draw" /><p><strong>{ATTACKS[item].name}</strong><span>{blocked ? "바니시가 막았어요" : ATTACKS[item].description}</span><small>{nameOf(state, from)} 님이 보냈어요</small></p></li>
      ))}
    </ul>
  );
}

function RoundPlay({ room, state, me, points, audio, reduced, preferences }: { reduced: boolean; room: RoomLink; state: RoomState; me: NonNullable<RoomState["me"]>; points: number; audio: ColorAudio; preferences: ReactNode }) {
  const { clock, send } = room;
  const { mode, round, startsAt } = state;
  const target = state.target!;
  const memoryEnd = startsAt + me.exposure;
  const [guess, setGuess] = useState(() => me.guess ?? initialGuess(mode, target));
  const [pair, setPair] = useState<{ other: Hsl; side: 0 | 1 } | undefined>(() => me.used.includes("diptych") ? { other: guess, side: 0 } : undefined);
  const [moves, setMoves] = useState<Partial<Record<Channel, number>>>({});
  const effectOf = (id: ItemId, used: readonly ItemEffect[]): ItemEffect => {
    // The same for this player all round, so a reload cannot draw a second hint.
    const roll = (salt: number) => (startsAt % 99_991 * .618034 + me.seat * salt + used.length * .271) % 1;
    return itemEffect(id, { mode, target, guess, accuracy: shownAccuracy(evaluateColor(mode, target, guess)), rolls: [roll(.377), roll(.713)], used });
  };
  const [used, setUsed] = useState<readonly ItemEffect[]>(() => me.used.reduce<readonly ItemEffect[]>((effects, id) => [...effects, effectOf(id, effects)], []));
  const [spendingNow, setSpendingNow] = useState(false);
  const [played, setPlayed] = useState<{ items: readonly HandId[]; held: number }>();
  const [replaying, setReplaying] = useState(false);
  const [veiled, setVeiled] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const spending = useRef<Promise<unknown>>(undefined);
  const now = useMoments(clock, [startsAt, memoryEnd, me.deadline]);
  const stage = sent || me.guess ? "wait" : now < startsAt ? "countdown" : now < memoryEnd ? "memory" : now < me.deadline ? "reproduce" : "late";

  const wasPlaying = useRef(false);
  useEffect(() => {
    if (stage === "late" && wasPlaying.current) setSent(true);
    wasPlaying.current = stage === "reproduce";
  }, [stage]);

  const answer = useRef({ guess, other: pair?.other });
  answer.current = { guess, other: pair?.other };
  useEffect(() => {
    if (!sent) return;
    let active = true;
    void (async () => {
      await spending.current;
      while (active && (await send("guess", { round, ...answer.current })).offline) await new Promise(done => setTimeout(done, 600));
    })();
    return () => { active = false; };
  }, [sent, send, round]);

  useEffect(() => {
    if (!replaying) return;
    const timer = setTimeout(() => setReplaying(false), AFTERIMAGE_MS);
    return () => clearTimeout(timer);
  }, [replaying]);

  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: "instant" }); }, [stage]);

  const attacks = state.attacks.filter(attack => attack.round === round && attack.to === me.seat);
  const hit = (id: AttackId) => attacks.some(attack => attack.item === id && !attack.blocked);
  const surround = (phase: "memory" | "reproduce") => phase === "reproduce" && hit("complement") ? css({ h: (guess.h + 180) % 360, s: 90, l: 50 })
    : state.variant === "illusion" ? illusionSurround(round, phase) : undefined;
  const waiting = state.players.filter(player => player.present || player.submitted);
  const done = waiting.filter(player => player.submitted || (player.seat === me.seat && stage === "wait")).length;
  const whyNot = (id: HandId) => isHelper(id) ? unusable(id, mode, used) : isAttack(id) ? "결과 화면에서 상대에게 써요" : "결과 화면에서 써요";
  const spend = (id: ItemId, from: HTMLElement) => {
    castItem({ id, from, use: used.length, audio, still: reduced });
    setUsed([...used, effectOf(id, used)]);
    setSpendingNow(true);
    setPlayed({ items: [id], held: me.hand.length });
    setError("");
    if (id === "afterimage") setVeiled(true);
    if (id === "diptych") setPair({ other: guess, side: 0 });
    spending.current = send("use", { round, item: id }).then(result => {
      setSpendingNow(false);
      if (!result.error) return;
      setUsed(used);
      setPlayed(undefined);
      setVeiled(false);
      if (id === "diptych") setPair(undefined);
      setError(result.error);
    });
  };
  const sample = pair
    ? <Diptych color={guess} other={pair.other} side={pair.side} surround={surround("reproduce")} onSwitch={() => { setGuess(pair.other); setPair({ other: guess, side: pair.side ? 0 : 1 }); }} />
    : <GameSample kind="guess" color={guess} surround={surround("reproduce")} />;
  const moving = useRef<Channel>(undefined);
  const change = useCallback((channel: Channel, value: number) => {
    moving.current = channel;
    setGuess(previous => ({ ...previous, [channel]: value }));
  }, []);

  // One drag is one move, however far it goes. On a keyboard it lasts until the slider loses focus.
  const fresco = hit("fresco");
  const release = useCallback(() => {
    const channel = moving.current;
    moving.current = undefined;
    if (channel) setMoves(previous => ({ ...previous, [channel]: (previous[channel] ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (!fresco) return;
    // A tap can change the slider just after the finger lifts.
    const up = () => setTimeout(release, 0);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    return () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
  }, [fresco, release]);

  return <>
    <Mast state={state} points={points} />
    {stage === "countdown" ? <div className="cr-stage" key={stage}>
      <div className="cm-stage-head"><h1 id="game-title" ref={title} tabIndex={-1}>{round}라운드</h1><Remaining until={startsAt} clock={clock} label="시작까지 남은 시간" onSecond={left => { if (left > 0 && left < 4) audio.play("tick"); }} /></div>
      <div className="cr-ready-stage"><RoundFacts exposureMs={me.exposure} factor={me.exposure / roomExposure(round, false, [])} />{attacks.length > 0 && <Hindrances state={state} attacks={attacks} />}</div>
    </div> : stage === "memory" ? <>
      <div className="cm-stage-head"><h1 id="game-title" ref={title} tabIndex={-1}>목표색을 기억하세요</h1><Remaining until={memoryEnd} clock={clock} tenths label="남은 기억 시간" /></div>
      <GameSample kind="target" color={target} surround={surround("memory")} dots={hit("pointillism")} />
    </> : stage === "reproduce" ? <>
      <div className="cm-stage-head"><h1 id="game-title" ref={title} tabIndex={-1}>기억한 색을 맞추세요</h1><Remaining until={me.deadline} clock={clock} label="남은 시간" onSecond={left => { if (left > 0 && left < 6) audio.play("tick"); }} /></div>
      <StageFrame used={used} name={state.players.find(player => player.seat === me.seat)?.name} signable={state.items} color={guess}>
        {replaying ? <GameSample kind="target" color={target} surround={surround("memory")} />
          : veiled ? <AfterimageVeil surround={surround("reproduce")} onLook={() => { audio.playItem("afterimage"); setVeiled(false); setReplaying(true); }}>{sample}</AfterimageVeil> : sample}
      </StageFrame>
      {used.length > 0 && <ItemsUsed used={used} info={handItem} mirrored={hit("print")} />}
      <div className="cm-play-actions" inert={replaying || veiled} data-veiled={veiled || undefined}>
        <div className="cm-controls" role="group" aria-label="색상 조절">
          {MODES.find(item => item.id === mode)!.channels.map(channel => <Slider key={channel} channel={channel} color={guess} effects={used} mirrored={hit("print")} onChange={change}
            left={fresco ? Math.max(0, FRESCO_MOVES - (moves[channel] ?? 0)) : undefined} onRelease={fresco ? release : undefined} />)}
        </div>
        <button className="cm-action" data-moves-on onClick={() => setSent(true)}>색 제출</button>
      </div>
      <p className="cr-note" role="status">{error || `${waiting.length}명 중 ${done}명이 제출했어요.`}</p>
      {preferences}
      {state.items && <ItemDock items={handAfter(me.hand, played)} info={handItem} still={reduced} audio={audio} isOff={whyNot}
        actions={(id, close) => veiled ? <p>잔상을 먼저 눌러서 봐 주세요</p> : whyNot(id) ? <p>{whyNot(id)}</p> : <button type="button" className="cm-action" disabled={replaying || spendingNow} onClick={event => { if (isHelper(id)) spend(id, event.currentTarget); close(); }}>쓰기</button>} />}
    </> : <>
      <div className="cm-stage-head"><h1 id="game-title" ref={title} tabIndex={-1}>{stage === "late" ? "시간이 지났어요" : "제출했어요"}</h1></div>
      {stage === "wait" && <GameSample kind="guess" color={me.guess ?? guess} />}
      <ul className="cr-waiting" aria-label="제출한 사람">
        {waiting.map(player => <li key={player.seat} data-done={player.submitted || player.seat === me.seat || undefined}>{player.name}</li>)}
      </ul>
      <p className="cr-note" role="status">{waiting.length}명 중 {done}명이 제출했어요. 모두 내면 바로 공개돼요.</p>
    </>}
  </>;
}

function AttackPanel({ room, state, me, gained, audio, reduced }: { room: RoomLink; state: RoomState; me: NonNullable<RoomState["me"]>; gained: readonly HandId[]; audio: ColorAudio; reduced: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The first card is already in hand, so running out of time keeps it.
  const [offer, setOffer] = useState(gained);
  // What the hand will be once the room has heard, shown while it still answers with the hand from before.
  const [settled, setSettled] = useState<{ from: string; hand: readonly HandId[] }>();
  const held = settled?.from === me.hand.join() ? settled.hand : me.hand;
  const others = held.filter((_, index) => index !== held.indexOf(offer[0]!));
  const coming = state.attacks.filter(attack => attack.round === state.round + 1);
  const guarding = state.guards.filter(guard => guard.round === state.round + 1);
  const guarded = guarding.some(guard => guard.seat === me.seat);
  const heard = useRef(coming.length);
  useEffect(() => {
    if (coming.length > heard.current) audio.playItem(coming.at(-1)!.item, .7);
    heard.current = coming.length;
  });
  const act = async (action: "attack" | "varnish", item: HandId, close: () => void, to?: number) => {
    setBusy(true);
    if (action === "varnish") audio.playItem("varnish", .7);
    const sent = await room.send(action, { round: state.round, item, to });
    setBusy(false);
    setError(sent.error ?? "");
    if (!sent.error) close();
  };
  const settle = async (kept?: HandId) => {
    setOffer([]);
    if (kept === offer[0]) return;
    setSettled({ from: me.hand.join(), hand: kept ? [...others, kept] : others });
    setBusy(true);
    const sent = kept ? await room.send("choose", { round: state.round, item: kept }) : await room.send("discard", { round: state.round, items: [offer[0]] });
    setBusy(false);
    setSettled(undefined);
    setError(sent.error ?? "");
  };
  const actions = (id: HandId, close: () => void) => <>
    {id === "varnish" ? (guarded ? <p>다음 라운드에는 이미 발랐어요</p> : <button type="button" className="cm-action" disabled={busy} onClick={() => act("varnish", id, close)}>바르기</button>)
      : !isAttack(id) ? <p>색을 맞출 때 쓸 수 있어요</p>
      : <><p>누구에게 보낼까요?</p>{state.players.filter(player => player.present && player.seat !== me.seat).map(player => {
        const onPlayer = coming.filter(attack => attack.to === player.seat);
        return <button key={player.seat} type="button" className="cm-action" disabled={busy || onPlayer.length >= MAX_ATTACKS || onPlayer.some(attack => attack.item === id)} onClick={() => act("attack", id, close, player.seat)}>{player.name}</button>;
      })}</>}
    {error && <p className="cr-error" role="alert">{error}</p>}
  </>;
  return <>
    {coming.length + guarding.length > 0 && <ul className="cr-log" aria-label="다음 라운드 방해">
      {guarding.map(({ seat }) => <li key={seat}><ItemIcon id="varnish" /><strong>{seat === me.seat ? "나" : nameOf(state, seat)}</strong><small>바니시</small></li>)}
      {coming.map(({ from, to, item, blocked }) => <li key={`${to}:${item}`}><ItemIcon id={item} /><span>{nameOf(state, from)} → <strong>{to === me.seat ? "나" : nameOf(state, to)}</strong></span><small>{ATTACKS[item].name}{blocked && " · 막음"}</small></li>)}
    </ul>}
    <ItemDock items={offer.length ? others : held} offer={offer} info={handItem} still={reduced} audio={audio}
      isOff={id => isHelper(id) || (id === "varnish" && guarded)} actions={actions} onTake={settle} onDecline={() => settle()} />
  </>;
}

function Reveal({ room, state, me, gained, audio, reduced, controls }: {
  room: RoomLink; state: RoomState; me: NonNullable<RoomState["me"]>; gained: readonly HandId[]; audio: ColorAudio; reduced: boolean; controls: ReactNode;
}) {
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const locked = progress >= 1;
  const { target, guesses } = state.rounds.at(-1)!;
  // The cards on offer cover the screen, so they wait until the multipliers have been seen.
  const showy = !reduced && guesses.some(boostOf);
  const [seen, setSeen] = useState(!showy);
  useEffect(() => {
    if (!locked) return;
    const timer = setTimeout(() => setSeen(true), showy ? 1200 : 0);
    return () => clearTimeout(timer);
  }, [locked, showy]);
  const before = standings(state.players, state.rounds.slice(0, -1));
  const after = standings(state.players, state.rounds);
  const own = guesses.find(guess => guess.seat === me.seat);
  const ownShown = own?.shown ?? 0;
  const { kind: boost, factor } = (own && boostOf(own)) ?? {};
  const list = useRef<HTMLOListElement>(null);
  const hurry = useRef<(ms: number) => void>(undefined);
  const tops = useRef(new Map<string, number>());
  const last = state.round >= LAST_ROUND;

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    const chime = () => audio.play(boost ? factor ? boost : "missed" : highestMilestone(ownShown, ownShown === 100));
    if (reduced) { setProgress(1); chime(); return; }
    let heard = 0;
    const stop = playTimeline(REVEAL_COUNT_MS, value => {
      const next = scoreRevealProgress(value);
      const score = Math.floor(ownShown * next);
      if (score > heard) audio.play("tick");
      heard = score;
      setProgress(next);
    }, chime, 250);
    hurry.current = stop.hurry;
    return stop;
  }, [audio, boost, factor, ownShown, reduced]);

  // Rows glide to their new places once the totals are in.
  useLayoutEffect(() => {
    for (const row of list.current?.children ?? []) {
      const { offsetTop, dataset } = row as HTMLElement;
      const was = tops.current.get(dataset.seat!);
      if (!reduced && was !== undefined && was !== offsetTop) row.animate([{ transform: `translateY(${was - offsetTop}px)` }, { transform: "none" }], { duration: 560, easing: "cubic-bezier(.3,.1,.2,1)" });
      tops.current.set(dataset.seat!, offsetTop);
    }
  });

  const count = (value: number) => locked ? value : Math.floor(value * progress);
  // An item's multiplier joins in when it lands, so the total jumps with it.
  const total = (seat: number) => {
    const guess = guesses.find(entry => entry.seat === seat);
    return (before.find(row => row.seat === seat)?.points ?? 0) + (locked ? guess?.points ?? 0 : count(guess?.shown ?? 0));
  };
  const here = state.players.filter(player => player.present && !player.bot);
  const isReady = ready || !!state.players.find(player => player.seat === me.seat)?.ready;
  return <>
    <Mast state={state} points={total(me.seat)} />
    <div className="cr-reveal" data-locked={locked || undefined}>
      <h1 id="game-title" className="sr-only">{state.round}라운드 결과</h1>
      <div className="cr-legend" aria-hidden="true"><span className="cr-pair"><span>고른 색</span><span>목표색</span></span><span>정확도</span></div>
      <ol ref={list}>
        {(locked ? after : before).map(({ seat, name, rank }) => {
          const guess = guesses.find(entry => entry.seat === seat);
          const boosted = guess && boostOf(guess);
          const suffered = state.attacks.filter(attack => attack.round === state.round && attack.to === seat && !attack.blocked);
          return (
            <li key={seat} data-seat={seat} data-mine={seat === me.seat || undefined}>
              <div className="cr-who">
                <strong>{locked && <span className="cr-rank">{rank}</span>}{name}</strong>
                <span>{isBot(state, seat) && "봇 · "}{formatPoints(total(seat))}점{suffered.map(({ item }) => <span key={item} title={ATTACKS[item].name}><ItemIcon id={item} /><span className="sr-only">{ATTACKS[item].name} 방해를 받음</span></span>)}</span>
              </div>
              <div className="cr-pair">
                {guess ? <span role="img" aria-label={`${name} 님이 고른 색`} style={{ background: css(guess.guess) }} /> : <span className="cr-none">못 냈어요</span>}
                <span style={{ background: css(target) }} />
              </div>
              <div className="cr-score"><strong>{guess ? count(guess.shown) : "—"}</strong>{locked && boosted && <><Multiplier {...boosted} colors={[css(target), css(guess.guess)]} still={reduced} /><span className="sr-only">{handItem(boosted.kind).name} {boosted.factor}배</span></>}</div>
            </li>
          );
        })}
      </ol>
      {!locked && <div className="cr-next"><p /><button className="cm-action cm-action--solid" onClick={() => hurry.current?.(RUSH_MS)}>다음</button></div>}
      {locked && <>
        {state.items && !last && seen && <AttackPanel room={room} state={state} me={me} gained={gained} audio={audio} reduced={reduced} />}
        <div className="cr-next">
          <p><NextIn until={state.nextAt} clock={room.clock} alone={here.length < 2} /></p>
          <button className="cm-action cm-action--solid" disabled={isReady} onClick={async () => {
            setReady(true);
            if ((await room.send("ready", { round: state.round })).error) setReady(false);
          }}>{isReady ? `기다리는 중 ${here.filter(player => player.ready || player.seat === me.seat).length}/${here.length}` : last ? "최종 결과" : "다음 라운드"}</button>
        </div>
        {controls}
      </>}
    </div>
  </>;
}

function NextIn({ until, clock, alone }: { alone: boolean; until: number; clock: () => number }) {
  const read = () => Math.max(0, Math.ceil((until - clock()) / 1000));
  const [left, setLeft] = useState(read);
  useEffect(() => { const timer = setInterval(() => setLeft(read()), 250); return () => clearInterval(timer); });
  return <>{alone ? "누르면" : "모두 누르면"} 바로, 아니면 {left}초 뒤에 넘어가요.</>;
}

function Over({ room, state, me, controls }: { room: RoomLink; state: RoomState; me: number; controls: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // People who joined after the last round have no colors to show.
  const played = state.players.filter(player => state.rounds.some(round => round.guesses.some(guess => guess.seat === player.seat)));
  const rows = standings(played, state.rounds);
  const winners = rows.filter(row => row.rank === 1);
  const host = state.host === me;
  return (
    <div className="cr-over">
      <div className="cr-title"><p>{winners.length > 1 ? "공동 1위" : "1위"}</p><h1 id="game-title">{winners.map(row => row.name).join(", ") || "기록이 없어요"}</h1></div>
      <ol className="cr-final">
        {rows.map(row => (
          <li key={row.seat} data-mine={row.seat === me || undefined}>
            <span>{row.rank}</span><strong>{row.name}{isBot(state, row.seat) && <small> 봇</small>}</strong>
            <div className="cr-strip">{state.rounds.map((round, index) => {
              const guess = round.guesses.find(entry => entry.seat === row.seat);
              return <span key={index} role="img" aria-label={`${index + 1}라운드 ${guess ? `${guess.points}점` : "못 냄"}`}><i style={guess && { background: css(guess.guess) }} /><i style={{ background: css(round.target) }} /></span>;
            })}</div>
            <b>{formatPoints(row.points)}점</b>
          </li>
        ))}
      </ol>
      <p className="cr-note">색 띠는 라운드마다 위가 고른 색, 아래가 목표색이에요.</p>
      <div className="cr-next">
        <p role="status">{error || (host ? "" : `${nameOf(state, state.host)} 님이 다시 모으면 이어서 할 수 있어요.`)}</p>
        {host && <button className="cm-action cm-action--solid" disabled={busy} onClick={async () => { setBusy(true); setError((await room.send("lobby")).error ?? ""); setBusy(false); }}>다시 모이기</button>}
      </div>
      {controls}
    </div>
  );
}

/** What this player did in a finished room game, for the awards. */
function recordRoom({ rounds, players, attacks, mode, variant }: RoomState, seat: number, id: string) {
  const moves = rounds.flatMap(({ target, guesses }, index) => {
    const own = guesses.find(guess => guess.seat === seat);
    return own ? [{ target, guess: own.guess, items: own.items, hits: attacks.filter(attack => attack.round === index + 1 && attack.to === seat && !attack.blocked).length }] : [];
  });
  if (!moves.length) return;
  const played = players.filter(player => rounds.some(round => round.guesses.some(guess => guess.seat === player.seat)));
  const rowsBefore = standings(played, rounds.slice(0, -1)), before = rowsBefore.find(row => row.seat === seat);
  const wasLast = !!before && before.rank > 1 && rowsBefore.every(row => row.points >= before.points);
  const comeback = rounds.length === ROUND_COUNT && played.filter(player => !player.bot).length > 1 && wasLast && standings(played, rounds).find(row => row.seat === seat)?.rank === 1;
  recordGame({ id, at: Date.now(), kind: "room", mode, variant, comeback, moves });
}

export default function ColorRoom({ code }: { code: string }) {
  const navigate = useNavigate();
  const room = useRoom(code);
  const { audio, soundEnabled, reduced, soundControl, motionControl } = useGamePreferences();
  const { state, problem } = room;
  const me = state?.me;
  const playing = state?.status === "playing";
  const inGame = playing && !!me;

  // What was in hand before the results came in tells which items are new.
  const held = useRef<{ round: string; count: number }>(undefined);
  const roundKey = `${state?.game}:${state?.round}`;
  const [gained, setGained] = useState<{ round: string; items: readonly HandId[] }>();
  if (inGame && state.revealed && gained?.round !== roundKey) setGained({ round: roundKey, items: held.current?.round === roundKey && me.hand.length > held.current.count ? me.pair ?? me.hand.slice(held.current.count) : [] });
  useEffect(() => { if (inGame && !state.revealed) held.current = { round: roundKey, count: me.hand.length }; });

  useEffect(() => {
    if (!inGame) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [inGame]);

  const over = state?.status === "over" ? state : undefined;
  const finished = over && `room:${code}:${over.game}`;
  useEffect(() => { if (over?.me && finished) recordRoom(over, over.me.seat, finished); }, [finished, !!over?.me]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => {
    if (me) void leaveRoom(code);
    navigate({ search: "?play=multi" });
  };
  const preferences = <div className="cm-preferences">{soundControl}{motionControl}</div>;
  const controls = <div className="cm-preferences cr-controls"><button type="button" className="cm-daily-text-button" onClick={leave}>방 나가기</button>{soundControl}{motionControl}</div>;
  const points = me && state ? standings(state.players, state.rounds).find(row => row.seat === me.seat)?.points ?? 0 : 0;

  return (
    <div className="cm-app" data-hand={playing && state.items || undefined} data-effects={reduced ? "off" : "on"} onPointerDown={() => { if (soundEnabled) audio.unlock(); }}>
      <div className="cm-shell">
        <main id="game" aria-labelledby="game-title">
          {problem === "offline" && <p className="cr-offline" role="alert">연결이 끊겼어요. 다시 잇고 있어요.</p>}
          {problem === "missing" ? <div className="cr-lobby"><div className="cr-title"><h1 id="game-title">없는 방이에요</h1><p>코드를 다시 확인해 주세요. 방은 하루가 지나면 사라져요.</p><button className="cm-action" onClick={leave}>돌아가기</button></div></div>
            : !state ? <p className="cr-loading" role="status">방을 찾고 있어요</p>
            : !me ? <><Join room={room} state={state} code={code} /><button type="button" className="cm-daily-text-button" onClick={leave}>돌아가기</button></>
            : state.status === "lobby" ? <Lobby room={room} state={state} me={me.seat} controls={controls} />
            : state.status === "over" ? <Over room={room} state={state} me={me.seat} controls={controls} />
            : state.revealed ? gained?.round === roundKey && <Reveal key={roundKey} room={room} state={state} me={me} gained={gained.items} audio={audio} reduced={reduced} controls={controls} />
            : <RoundPlay key={roundKey} room={room} state={state} me={me} points={points} audio={audio} reduced={reduced} preferences={preferences} />}
        </main>
      </div>
      <AwardReveal hold={inGame} still={reduced} audio={audio} />
    </div>
  );
}
