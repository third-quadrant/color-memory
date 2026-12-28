import { useSyncExternalStore } from "react";
import { ApiError, api } from "./api";
import { applyGame, emptyProgress, gameKey, type AwardGame, type Member, type Progress } from "./color-awards";
import { GAME_HOST, isSignInKey, playerHeaders, readSignIn, saveNickname, saveSignIn } from "./ranking-client";

export type Account = {
  /** `offline` keeps the sign-in, but what it holds could not be read yet. */
  status: "out" | "loading" | "offline" | "in";
  login?: string; member?: Member;
  /** Awards won but not shown yet. */
  gained: readonly string[];
};
type Waiting = { /** The account it was played under. Null when nobody was signed in. */ login: string | null; game: AwardGame };
type Welcome = { token: string; code?: string; member: Member };

const WAITING_KEY = "color-memory.award-games.v1";
const MAX_WAITING = 300;
const BATCH = 20;

let account: Account = { status: readSignIn() ? "loading" : "out", login: readSignIn()?.login, gained: [] };
const readers = new Set<() => void>();
function update(next: Partial<Account>) {
  account = { ...account, ...next };
  readers.forEach(read => read());
}
export const useAccount = () => useSyncExternalStore(read => { readers.add(read); return () => readers.delete(read); }, () => account);

const call = <T,>(path: string, body?: unknown) => api<T>(`${GAME_HOST}/api/account${path}`, {
  headers: playerHeaders(), ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
});

let waiting: Waiting[] = [];
function readWaiting() {
  try { waiting = JSON.parse(localStorage.getItem(WAITING_KEY) ?? "[]") as Waiting[]; } catch { /* Kept for this visit only. */ }
  return waiting;
}
function saveWaiting(next: Waiting[]) {
  waiting = next.slice(-MAX_WAITING);
  try { localStorage.setItem(WAITING_KEY, JSON.stringify(waiting)); } catch { /* Kept for this visit only. */ }
}

/** How the games played here without an account would count. */
export function guestProgress(): { games: number; progress: Progress } {
  const games = readWaiting().filter(({ login }) => login === null).map(({ game }) => game);
  return { games: games.length, progress: games.reduce(applyGame, emptyProgress()) };
}

function forget() {
  const linked = readSignIn()?.linked;
  saveSignIn();
  // A nickname that belongs to the account can't be used here once it is gone.
  if (!linked) saveNickname("");
  update({ status: "out", login: undefined, member: undefined, gained: [] });
}

let sending = false;
async function sendGames() {
  if (sending) return;
  sending = true;
  try {
    for (let login = readSignIn()?.login; login; login = readSignIn()?.login) {
      const batch = readWaiting().filter(entry => entry.login === login).slice(0, BATCH);
      if (!batch.length) break;
      const { progress, gained } = await call<{ progress: Progress; gained: string[] }>("/games", { games: batch.map(({ game }) => game) });
      const sent = new Set(batch.map(({ game }) => game.id));
      saveWaiting(readWaiting().filter(entry => entry.login !== login || !sent.has(entry.game.id)));
      if (readSignIn()?.login === login) update({ member: account.member && { ...account.member, progress }, gained: [...account.gained, ...gained] });
    }
  } catch (error) {
    // Anything else is tried again after the next game or visit.
    if (error instanceof ApiError && error.status === 401) forget();
  } finally { sending = false; }
}

/** Keeps a finished game and counts it toward the awards, now or once there is an account. */
export function recordGame(game: AwardGame) {
  const login = readSignIn()?.login ?? null, kept = readWaiting();
  if (!kept.some(entry => entry.login === login && gameKey(entry.game) === gameKey(game))) saveWaiting([...kept, { login, game }]);
  void sendGames();
}

function enter({ token, member }: Welcome, adopt = false) {
  saveSignIn({ token, login: member.login, linked: member.linked });
  if (adopt) saveWaiting(readWaiting().map(entry => entry.login === null ? { ...entry, login: member.login } : entry));
  saveNickname(member.nickname ?? "");
  update({ status: "in", login: member.login, member, gained: [] });
  void sendGames();
}

export async function loadAccount() {
  const kept = readSignIn(true);
  if (!kept) { if (account.status !== "out") update({ status: "out", login: undefined, member: undefined, gained: [] }); return; }
  if (account.status !== "in" || account.login !== kept.login) update({ status: "loading", login: kept.login, member: undefined });
  try {
    const member = await call<Member>("/me");
    if (readSignIn()?.token !== kept.token) return;
    saveNickname(member.nickname ?? "");
    update({ status: "in", member });
    void sendGames();
  } catch (error) {
    if (readSignIn()?.token !== kept.token) return;
    if (error instanceof ApiError && error.status === 401) forget();
    else if (account.status !== "in") update({ status: "offline" });
  }
}

export async function signUp(login: string, password: string) {
  const welcome = await call<Welcome>("/signup", { login, password });
  enter(welcome, true);
  return welcome.code!;
}
export async function logIn(login: string, password: string) { enter(await call<Welcome>("/login", { login, password })); }
export async function recover(login: string, code: string, password: string) {
  const welcome = await call<Welcome>("/recover", { login, code, password });
  enter(welcome);
  return welcome.code!;
}
export async function changePassword(password: string, next: string) {
  const welcome = await call<Welcome>("/password", { password, next });
  enter(welcome);
  return welcome.code!;
}
export async function logOut(everywhere = false) {
  await call("/logout", { everywhere });
  forget();
}
export async function deleteAccount(password: string) {
  const { login } = account;
  await call("/delete", { password });
  saveWaiting(readWaiting().filter(entry => entry.login !== login));
  forget();
}
export const clearGained = () => update({ gained: [] });

void loadAccount();
addEventListener("storage", event => { if (isSignInKey(event.key)) void loadAccount(); });
