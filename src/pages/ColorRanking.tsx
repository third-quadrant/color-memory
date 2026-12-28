import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAboveKeyboard } from "../lib/above-keyboard";
import { ApiError } from "../lib/api";
import { dailyDay, formatDailyDay } from "../lib/color-daily";
import { MODES, formatPoints } from "../lib/color-game";
import { boardId, cleanNickname, type Board, type Move, type Ranking, type Submitted } from "../lib/color-ranking";
import { claimNickname, fetchRanking, submitRun } from "../lib/ranking-client";

export const failure = (error: unknown) => error instanceof ApiError && !error.demo ? error.message : "연결하지 못했어요. 잠시 뒤 다시 시도해 주세요";

function NicknameForm({ nickname, action, onSubmit }: { nickname: string; action: (changed: boolean) => string; onSubmit: (nickname: string) => Promise<void> }) {
  const id = useId();
  const [value, setValue] = useState(nickname);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const cleaned = cleanNickname(value);
  const changed = !!nickname && !!cleaned && cleaned.toLowerCase() !== nickname.toLowerCase();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!cleaned) { setError("닉네임은 2~10자의 글자와 숫자로 적어 주세요"); return; }
    setBusy(true);
    setError("");
    try { await onSubmit(cleaned); }
    catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  };

  return (
    <form className="cm-nickname-form" onSubmit={submit} noValidate>
      <label htmlFor={id}>닉네임</label>
      <div>
        <input id={id} name="nickname" value={value} maxLength={20} autoComplete="off" spellCheck={false} aria-invalid={!!error} aria-describedby={`${id}-note`}
          onChange={event => { setValue(event.currentTarget.value); setError(""); }} />
        <button className="cm-action" disabled={busy}>{busy ? "잠시만요" : action(changed)}</button>
      </div>
      <p id={`${id}-note`} role="status" data-error={!!error || undefined}>{error || (changed ? `바꾸면 ‘${nickname}’ 이름과 기록은 랭킹에 남지만, 그 이름은 누구나 이어서 쓸 수 있어요.` : "")}</p>
    </form>
  );
}

export function RankingEntry({ nickname, onNickname, onOpen }: { nickname: string; onNickname: (nickname: string) => void; onOpen: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="cm-ranking-entry" aria-label="랭킹">
      <div>
        <button type="button" className="cm-daily-text-button" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          {nickname ? <><strong>{nickname}</strong>&nbsp;닉네임 바꾸기</> : "닉네임 정하기"}
        </button>
        <button type="button" className="cm-daily-text-button" onClick={onOpen}>랭킹 보기</button>
      </div>
      {editing && <NicknameForm nickname={nickname} action={() => "저장"} onSubmit={async name => {
        onNickname((await claimNickname(name)).nickname);
        setEditing(false);
      }} />}
    </section>
  );
}

export function RankingSubmit({ board, moves, nickname, onNickname, onOpen }: {
  board: Board; moves: Move[]; nickname: string; onNickname: (nickname: string) => void; onOpen: () => void;
}) {
  // One id per finished game: sending it again moves the score instead of adding a second one.
  const [runId] = useState(() => crypto.randomUUID());
  const [sent, setSent] = useState<Submitted>();
  const [editing, setEditing] = useState(true);
  return (
    <section className="cm-ranking-submit" aria-label="랭킹에 올리기">
      {sent && (
        <p role="status" className="cm-ranking-sent">
          <strong>{sent.nickname}</strong>{sent.rank && <> {sent.rank}위</>}
          {sent.kept && <small>오늘은 이 닉네임의 첫 점수 {formatPoints(sent.points ?? 0)}점이 이미 올라가 있어요.</small>}
        </p>
      )}
      {editing && <NicknameForm key={nickname} nickname={nickname} action={changed => sent || changed ? "이 이름으로 올리기" : "랭킹에 올리기"} onSubmit={async name => {
        const result = await submitRun(runId, board, name, moves);
        setSent(result);
        setEditing(false);
        onNickname(result.nickname);
      }} />}
      <div>
        {!editing && <button type="button" className="cm-daily-text-button" onClick={() => setEditing(true)}>다른 닉네임으로 올리기</button>}
        <button type="button" className="cm-daily-text-button" onClick={onOpen}>랭킹 보기</button>
      </div>
    </section>
  );
}

export function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className="cm-formats">
      <legend className="sr-only">{label}</legend>
      <div style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([id, text]) => <label key={id}><input type="radio" className="sr-only" name={name} checked={id === value} onChange={() => onChange(id)} />{text}</label>)}
      </div>
    </fieldset>
  );
}

export const modeNames = { full: "풀컬러", mono: "모노크롬", saturation: "채도" } as const;

export function RankingDialog({ initial, onClose }: { initial: Board; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<"daily" | "survival" | "items">(initial.kind === "survival" && initial.items ? "items" : initial.kind);
  const [mode, setMode] = useState(initial.kind === "survival" ? initial.mode : "full");
  const [variant, setVariant] = useState(initial.kind === "survival" ? initial.variant : "standard");
  const day = initial.kind === "daily" ? initial.day : dailyDay();
  const board: Board = kind === "daily" ? { kind, day } : { kind: "survival", mode, variant, items: kind === "items" };
  const id = boardId(board);
  const [loaded, setLoaded] = useState<{ id: string; ranking?: Ranking; error?: string }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useAboveKeyboard(dialog);
  useEffect(() => {
    let current = true;
    fetchRanking(board).then(ranking => { if (current) setLoaded({ id, ranking }); }, error => { if (current) setLoaded({ id, error: failure(error) }); });
    return () => { current = false; };
    // `id` spells out the whole board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, attempt]);
  const shown = loaded?.id === id ? loaded : undefined;

  return (
    <dialog ref={dialog} className="cm-ranking" aria-labelledby="ranking-title" onClose={onClose} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="cm-ranking-body">
        <header><h2 id="ranking-title">랭킹</h2><button type="button" className="cm-daily-text-button" onClick={() => dialog.current?.close()}>닫기</button></header>
        <Choices label="랭킹 종류" value={kind} onChange={setKind} options={[["daily", "오늘의 5색"], ["survival", "서바이벌"], ["items", "아이템전"]]} />
        {kind === "daily" ? <time className="cm-daily-result-date" dateTime={day}>{formatDailyDay(day)}</time> : <>
          <Choices label="모드" value={mode} onChange={setMode} options={MODES.map(item => [item.id, modeNames[item.id]] as const)} />
          <Choices label="배경" value={variant} onChange={setVariant} options={[["standard", "기본"], ["illusion", "착시 모드"]]} />
        </>}
        <div className="cm-ranking-list" aria-live="polite" aria-busy={!shown}>
          {!shown ? <p>불러오고 있어요</p>
            : shown.error ? <><p>{shown.error}</p><button type="button" className="cm-daily-text-button" onClick={() => { setLoaded(undefined); setAttempt(attempt + 1); }}>다시 불러오기</button></>
            : !shown.ranking!.rows.length ? <p>아직 기록이 없어요. 첫 번째로 올려 보세요.</p>
            : <ol>{shown.ranking!.rows.map(row => (
              <li key={row.rank} value={row.rank} data-mine={row.mine || undefined}>
                <span>{row.rank}</span><strong>{row.name}{row.mine && <small>나</small>}</strong><span>{formatPoints(row.points)}점</span>
              </li>
            ))}</ol>}
        </div>
      </div>
    </dialog>
  );
}
