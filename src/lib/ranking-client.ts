import { useSyncExternalStore } from "react";
import { api } from "./api";
import { boardId, type Board, type Move, type Ranking, type Submitted } from "./color-ranking";

// GitHub Pages only serves files, so that copy shares the ranking and rooms of the BAZE address.
export const GAME_HOST = import.meta.env.MODE === "github-pages" ? "https://color.baze.cloud" : "";

const PLAYER_KEY = "color-memory.player.v1";
const NICKNAME_KEY = "color-memory.nickname.v1";

let playerKey: string | undefined;
export function readPlayerKey() {
  if (playerKey) return playerKey;
  try { playerKey = localStorage.getItem(PLAYER_KEY) ?? undefined; } catch { /* Kept for this visit only. */ }
  if (!playerKey) {
    playerKey = crypto.randomUUID();
    try { localStorage.setItem(PLAYER_KEY, playerKey); } catch { /* Kept for this visit only. */ }
  }
  return playerKey;
}

let nickname: string | undefined;
const readers = new Set<() => void>();
export function readNickname() {
  try { nickname ??= localStorage.getItem(NICKNAME_KEY) ?? ""; } catch { /* Kept for this visit only. */ }
  return nickname ?? "";
}
export function saveNickname(next: string) {
  nickname = next;
  try { localStorage.setItem(NICKNAME_KEY, next); } catch { /* Kept for this visit only. */ }
  readers.forEach(read => read());
}
export const useNickname = () => useSyncExternalStore(read => { readers.add(read); return () => readers.delete(read); }, readNickname);

/** Who is signed in here. The token goes with every request, so a nickname belongs to the account. */
export type SignIn = { token: string; login: string; /** The nickname stays with this browser after signing out. */ linked?: boolean };
const SIGN_IN_KEY = "color-memory.session.v1";
let signIn: SignIn | undefined;
let signInRead = false;
export function readSignIn(fresh = false): SignIn | undefined {
  if (signInRead && !fresh) return signIn;
  signInRead = true;
  try {
    const kept = JSON.parse(localStorage.getItem(SIGN_IN_KEY) ?? "null") as SignIn | null;
    signIn = kept?.token && kept.login ? kept : undefined;
  } catch { /* Kept for this visit only. */ }
  return signIn;
}
export function saveSignIn(next?: SignIn) {
  signIn = next;
  signInRead = true;
  try { if (next) localStorage.setItem(SIGN_IN_KEY, JSON.stringify(next)); else localStorage.removeItem(SIGN_IN_KEY); } catch { /* Kept for this visit only. */ }
}
export const isSignInKey = (key: string | null) => key === SIGN_IN_KEY || key === null;
export function playerHeaders(): Record<string, string> {
  const token = readSignIn()?.token;
  return { "content-type": "application/json", "x-player-key": readPlayerKey(), ...(token && { "x-session": token }) };
}

const call = <T,>(path: string, body?: unknown) => api<T>(`${GAME_HOST}/api/ranking${path}`, {
  headers: playerHeaders(),
  ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
});

export const fetchRanking = (board: Board) => call<Ranking>(`?board=${encodeURIComponent(boardId(board))}`);
export const claimNickname = (nickname: string) => call<{ nickname: string }>("/name", { nickname });
export const submitRun = (id: string, board: Board, nickname: string, moves: Move[]) => call<Submitted>("/runs", { id, board: boardId(board), nickname, moves });
