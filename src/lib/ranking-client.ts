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

export function readNickname() {
  try { return localStorage.getItem(NICKNAME_KEY) ?? ""; } catch { return ""; }
}
export function saveNickname(nickname: string) {
  try { localStorage.setItem(NICKNAME_KEY, nickname); } catch { /* Kept for this visit only. */ }
}

const call = <T,>(path: string, body?: unknown) => api<T>(`${GAME_HOST}/api/ranking${path}`, {
  headers: { "content-type": "application/json", "x-player-key": readPlayerKey() },
  ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
});

export const fetchRanking = (board: Board) => call<Ranking>(`?board=${encodeURIComponent(boardId(board))}`);
export const claimNickname = (nickname: string) => call<{ nickname: string }>("/name", { nickname });
export const submitRun = (id: string, board: Board, nickname: string, moves: Move[]) => call<Submitted>("/runs", { id, board: boardId(board), nickname, moves });
