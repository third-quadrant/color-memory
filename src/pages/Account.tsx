import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAboveKeyboard } from "../lib/above-keyboard";
import { changePassword, deleteAccount, guestProgress, loadAccount, logIn, logOut, recover, signUp, useAccount } from "../lib/account-client";
import { LOGIN_RULE, cleanLogin, cleanRecoveryCode, passwordProblem } from "../lib/color-awards";
import { AwardVault } from "./Awards";
import { Choices, failure } from "./ColorRanking";

export function AccountButton({ onOpen }: { onOpen: () => void }) {
  const { status, login, member } = useAccount();
  return <button type="button" className="ac-button" onClick={onOpen}>{status === "out" ? "로그인" : <><strong>{login}</strong>{member && <> 어워드 {Object.keys(member.progress.awards).length}</>}</>}</button>;
}

type Field = { name: string; label: string; type?: "password"; autoComplete: string; maxLength?: number };
/** `check` says what is wrong before anything is sent. */
function AccountForm({ fields, action, note, danger, check, onSubmit }: {
  fields: readonly Field[]; action: string; note?: ReactNode; danger?: boolean; check?: (values: Record<string, string>) => string | undefined; onSubmit: (values: Record<string, string>) => Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value)]));
    const problem = check?.(values);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError("");
    try { await onSubmit(values); }
    catch (reason) { setError(failure(reason)); }
    finally { setBusy(false); }
  };
  return (
    <form className="ac-form" onSubmit={submit} noValidate>
      {fields.map(({ name, label, type, autoComplete, maxLength = 100 }) => (
        <div key={name} className="ac-field">
          <label htmlFor={`${id}-${name}`}>{label}</label>
          <input id={`${id}-${name}`} name={name} type={type && !shown ? type : "text"} autoComplete={autoComplete} maxLength={maxLength} autoCapitalize="none" spellCheck={false} aria-describedby={`${id}-note`} onChange={() => setError("")} />
          {type && <button type="button" aria-label="비밀번호 보기" aria-pressed={shown} onMouseDown={event => event.preventDefault()} onClick={() => setShown(!shown)}>{shown ? "숨기기" : "보기"}</button>}
        </div>
      ))}
      {(error || note) && <p id={`${id}-note`} className="ac-note" role="status" data-error={!!error || undefined}>{error || note}</p>}
      <button className={`cm-action ${danger ? "ac-danger" : "cm-action--solid"}`} disabled={busy}>{busy ? "잠시만요" : action}</button>
    </form>
  );
}

const LOGIN: Field = { name: "login", label: "아이디", autoComplete: "username", maxLength: 20 };
const password = (label: string, fresh: boolean, name = "password"): Field => ({ name, label, type: "password", autoComplete: fresh ? "new-password" : "current-password" });

function CodeNotice({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState<"yes" | "no">();
  return <>
    <p className="ac-note">비밀번호를 잊었을 때 필요한 코드예요. <strong style={{ color: "var(--cm-ink)" }}>지금 한 번만 보여 드려요.</strong> 비밀번호와 이 코드를 모두 잃으면 계정을 되찾을 수 없어요.</p>
    <p className="ac-code" data-code>{code}</p>
    <div className="ac-links">
      <button type="button" className="cm-action" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied("yes"), () => setCopied("no"))}>복사하기</button>
      <button type="button" className="cm-action cm-action--solid" onClick={onDone}>적어 뒀어요</button>
    </div>
    <p className="ac-note" role="status">{copied === "yes" ? "복사했어요. 안전한 곳에 붙여 넣어 두세요." : copied === "no" ? "복사하지 못했어요. 코드를 직접 적어 주세요." : ""}</p>
  </>;
}

type View = "main" | "recover" | "browse" | "manage";
export function AccountDialog({ still, onClose }: { still: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { status, login, member } = useAccount();
  const [view, setView] = useState<View>("main");
  const [tab, setTab] = useState<"signup" | "login">("login");
  const [code, setCode] = useState<string>();
  const [guest] = useState(guestProgress);
  const [error, setError] = useState("");
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useAboveKeyboard(dialog);
  useEffect(() => { if (status === "offline") void loadAccount(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const top = useRef<HTMLHeadingElement>(null);
  const shownView = code ? "code" : `${status === "out"}:${view}`;
  useEffect(() => { dialog.current?.scrollTo({ top: 0 }); top.current?.focus({ preventScroll: true }); }, [shownView]);

  const leave = async (everywhere: boolean) => {
    setError("");
    try { await logOut(everywhere); setTab("login"); setView("main"); } catch (reason) { setError(failure(reason)); }
  };
  const back = <button type="button" className="cm-daily-text-button" onClick={() => setView("main")}>뒤로</button>;
  const [title, wide, body]: [string, boolean, ReactNode] = code ? ["복구 코드", false, <CodeNotice key="code" code={code} onDone={() => { setCode(undefined); setView("main"); }} />]
    : status === "out" ? view === "recover" ? ["비밀번호 찾기", false, <>
        <AccountForm key="recover" action="새 비밀번호로 바꾸기" note="바꾸면 모든 기기에서 로그아웃되고 새 복구 코드가 나와요." fields={[LOGIN, { name: "code", label: "복구 코드", autoComplete: "off", maxLength: 40 }, password("새 비밀번호", true)]}
          check={values => !cleanLogin(values.login) ? LOGIN_RULE : !cleanRecoveryCode(values.code) ? "복구 코드를 적어 주세요" : passwordProblem(values.password, cleanLogin(values.login)!)}
          onSubmit={async values => setCode(await recover(values.login!, values.code!, values.password!))} />
        <div>{back}</div>
      </>] : view === "browse" ? ["어워드", true, <>
        <p className="ac-note">{guest.games ? `로그인하지 않고 끝낸 ${guest.games}판의 기록이에요. 가입하면 이 기록부터 이어져요.` : "로그인하지 않고 게임을 끝내도 기록이 쌓이고, 가입할 때 합쳐져요."}</p>
        <AwardVault progress={guest.progress} still={still} />
      </>] : ["로그인", false, <>
        <Choices label="로그인 또는 가입" value={tab} onChange={setTab} options={[["login", "로그인"], ["signup", "가입"]]} />
        {tab === "login" ? <AccountForm key="login" action="로그인" fields={[LOGIN, password("비밀번호", false)]}
          check={values => !values.login || !values.password ? "아이디와 비밀번호를 적어 주세요" : undefined} onSubmit={values => logIn(values.login!, values.password!)} />
          : <AccountForm key="signup" action="가입하기" fields={[LOGIN, password("비밀번호", true)]}
            note={<>어워드를 모으고 다른 기기에서도 볼 수 있어요. 이메일과 전화번호는 받지 않아요.{guest.games > 0 && ` 여기서 끝낸 ${guest.games}판도 함께 합쳐요.`}</>}
            check={values => { const login = cleanLogin(values.login); return !login ? LOGIN_RULE : passwordProblem(values.password, login); }}
            onSubmit={async values => setCode(await signUp(values.login!, values.password!))} />}
        <div className="ac-links">
          {tab === "login" && <button type="button" className="cm-daily-text-button" onClick={() => setView("recover")}>비밀번호를 잊었어요</button>}
          <button type="button" className="cm-daily-text-button" onClick={() => setView("browse")}>어워드 둘러보기</button>
        </div>
      </>]
    : view === "manage" ? ["계정 관리", false, <div className="ac-manage" key="manage">
        <div>{back}</div>
        <section><h3>로그아웃</h3><div className="ac-links"><button type="button" className="cm-action" onClick={() => leave(false)}>이 기기에서 로그아웃</button><button type="button" className="cm-daily-text-button" onClick={() => leave(true)}>모든 기기에서 로그아웃</button></div>{error && <p className="ac-note" data-error role="alert">{error}</p>}</section>
        <section><h3>비밀번호 바꾸기</h3><AccountForm action="바꾸기" note="다른 기기에서는 로그아웃되고 새 복구 코드가 나와요." fields={[password("지금 비밀번호", false), password("새 비밀번호", true, "next")]}
          check={values => passwordProblem(values.next, login!)} onSubmit={async values => setCode(await changePassword(values.password!, values.next!))} /></section>
        <section><h3>계정 삭제</h3><AccountForm danger action="계정 삭제하기" note="어워드와 기록이 모두 지워지고 되돌릴 수 없어요. 랭킹에 올린 점수는 남아요." fields={[password("비밀번호", false)]}
          onSubmit={async values => { await deleteAccount(values.password!); setView("main"); }} /></section>
      </div>]
    : [login ?? "", !!member, member ? <AwardVault key="vault" progress={member.progress} still={still} />
      : status === "loading" ? <p className="ac-note" role="status">불러오고 있어요</p>
      : <div><p className="ac-note">연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.</p><button type="button" className="cm-action" onClick={() => void loadAccount()}>다시 불러오기</button></div>];
  return (
    <dialog ref={dialog} className="ac" data-wide={wide || undefined} aria-labelledby="account-title" onClose={onClose}
      onCancel={event => { if (code) event.preventDefault(); }} onClick={event => { if (!code && event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="ac-body">
        <header><h2 id="account-title" ref={top} tabIndex={-1} style={{ outline: "none" }}>{title}</h2>
          {!code && <div className="ac-links">{status !== "out" && view !== "manage" && <button type="button" className="cm-daily-text-button" onClick={() => setView("manage")}>계정 관리</button>}
            {status === "out" && view === "browse" && back}
            <button type="button" className="cm-daily-text-button" onClick={() => dialog.current?.close()}>닫기</button></div>}
        </header>
        {body}
      </div>
    </dialog>
  );
}
