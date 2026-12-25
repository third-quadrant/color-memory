import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "./api";
import type { BotLevel } from "./color-bot";
import { parseRoomCode, type RoomSettings, type RoomState } from "./color-room";
import { GAME_HOST, readNickname, readPlayerKey } from "./ranking-client";

const NAME_KEY = "color-memory.room-name.v1";
export function readRoomName() {
  try { return localStorage.getItem(NAME_KEY) ?? readNickname(); } catch { return readNickname(); }
}
export function saveRoomName(name: string) {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* Kept for this visit only. */ }
}

export function roomLink(address: string, code: string) {
  const url = new URL(import.meta.env.BASE_URL, address);
  url.searchParams.set("room", code);
  return url.href;
}
export const roomFromSearch = (search: string) => parseRoomCode(new URLSearchParams(search).get("room") ?? "");

const call = <T,>(path: string, body?: unknown) => api<T>(`${GAME_HOST}/api/rooms${path}`, {
  headers: { "content-type": "application/json", "x-player-key": readPlayerKey() },
  ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
});
export const createRoom = (settings: RoomSettings & { bots?: readonly BotLevel[]; name?: string }) => call<{ code: string }>("", settings);
export const joinRoom = (code: string, name: string) => call<RoomState>(`/${code}/join`, { name });
export const leaveRoom = (code: string) => call<{ ok: true }>(`/${code}/leave`, {}).catch(() => undefined);

export type Sent = { error?: string; offline?: boolean };
export type RoomLink = { state?: RoomState; problem?: "missing" | "offline"; clock: () => number; send: (action: string, body?: unknown) => Promise<Sent> };

const POLL_MS = 1000;

/** Keeps asking for the room, and keeps this device's clock in step with the server's. */
export function useRoom(code: string): RoomLink {
  const [state, setState] = useState<RoomState>();
  const [problem, setProblem] = useState<RoomLink["problem"]>();
  const sync = useRef({ trip: Infinity, offset: 0 });
  const latest = useRef({ now: 0, text: "" });
  const clock = useCallback(() => Date.now() + sync.current.offset, []);

  const request = useCallback(async (path: string, body?: unknown) => {
    const asked = Date.now();
    const next = await call<RoomState>(`/${code}${path}`, body);
    const trip = Date.now() - asked;
    // The quickest answer gives the closest reading of the server's clock.
    if (trip <= sync.current.trip) sync.current = { trip, offset: next.now - asked - trip / 2 };
    setProblem(undefined);
    if (next.now < latest.current.now) return;
    // Most answers say nothing new, and then the screen is left alone.
    const text = JSON.stringify({ ...next, now: 0 });
    if (text !== latest.current.text) setState(next);
    latest.current = { now: next.now, text };
  }, [code]);

  const send = useCallback(async (action: string, body: unknown = {}): Promise<Sent> => {
    try {
      await request(`/${action}`, body);
      return {};
    } catch (error) {
      const known = error instanceof ApiError && !error.demo;
      return { error: known ? error.message : "연결하지 못했어요. 잠시 뒤 다시 시도해 주세요", offline: !known };
    }
  }, [request]);

  useEffect(() => {
    let active = true, timer = 0, failures = 0, asking = false;
    const poll = async () => {
      if (asking) return;
      asking = true;
      clearTimeout(timer);
      try {
        await request("");
        failures = 0;
      } catch (error) {
        if (active && error instanceof ApiError && error.status === 404 && !error.demo) { setProblem("missing"); return; }
        if (active && ++failures > 2) setProblem("offline");
      } finally { asking = false; }
      if (active) timer = window.setTimeout(poll, POLL_MS);
    };
    const wake = () => { if (!document.hidden) void poll(); };
    void poll();
    document.addEventListener("visibilitychange", wake);
    return () => { active = false; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
  }, [request]);

  return { state, problem, clock, send };
}
