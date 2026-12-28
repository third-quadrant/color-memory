import type { Context } from "hono";
import { type Bindings, playerId, sha256 } from "./lib";

type C = Context<{ Bindings: Bindings }>;
export type AccountRow = { id: string; login: string; password: string; recovery: string; owner: string; progress: string; stamp: string };

const SESSION_MS = 180 * 86_400_000;
const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");

/** Only the hash is stored, so a copy of the database logs nobody in. */
export async function openSession(db: D1Database, account: string) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await db.batch([
    db.prepare("DELETE FROM account_session WHERE expires_at < ?").bind(Date.now()),
    db.prepare("INSERT INTO account_session (token, account, expires_at) VALUES (?, ?, ?)").bind(await sha256(token), account, Date.now() + SESSION_MS),
  ]);
  return token;
}

export async function sessionHash(c: C) {
  const token = c.req.header("x-session");
  return token && /^[0-9a-f]{64}$/.test(token) ? sha256(token) : undefined;
}

export async function signedIn(c: C) {
  const token = await sessionHash(c);
  return token ? await c.env.DB.prepare("SELECT a.* FROM account_session s JOIN account a ON a.id = s.account WHERE s.token = ? AND s.expires_at > ?").bind(token, Date.now()).first<AccountRow>() ?? undefined : undefined;
}

/** Who holds a nickname: the account when signed in, otherwise the browser. */
export async function nameOwner(c: C) {
  return (await signedIn(c))?.owner ?? await playerId(c);
}
