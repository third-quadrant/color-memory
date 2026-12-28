import { Hono, type Context } from "hono";
import {
  LOGIN_RULE, applyGame, cleanLogin, cleanRecoveryCode, emptyProgress, gainedAwards, gameKey, parseGame, passwordProblem, type Member, type Progress,
} from "../src/lib/color-awards";
import { type Bindings, bad, checkSecret, hashSecret, pagesCors, playerId, rateLimited, sameToken } from "./lib";
import { openSession, sessionHash, signedIn, type AccountRow } from "./session";

type C = Context<{ Bindings: Bindings }>;
const account = new Hono<{ Bindings: Bindings }>();
account.use("*", pagesCors);

const RELOAD = "새로고침한 뒤 다시 시도해 주세요";
const SIGN_IN = "다시 로그인해 주세요";
const WAIT = "여러 번 틀려서 잠시 막았어요. 15분 뒤 다시 시도해 주세요";
const QUARTER = 900;

// Workers refuse more than this many rounds.
const ROUNDS = 100_000;
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
async function stretch(password: string, salt: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: ROUNDS }, key, 256));
}
async function hashPassword(password: string) {
  const salt = crypto.randomUUID();
  return `${salt}:${await stretch(password, salt)}`;
}
/** Takes as long for an account that does not exist, so the wait gives nothing away. */
async function checkPassword(stored: string | undefined, password: unknown) {
  const [salt, hash] = (stored ?? "nobody:").split(":");
  const got = await stretch(typeof password === "string" ? password.slice(0, 200) : "", salt!);
  return sameToken(got, hash ?? "");
}

const newCode = () => [...crypto.getRandomValues(new Uint8Array(20))].map(byte => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[byte % 31]).join("").replace(/.{5}(?=.)/g, "$&-");
const body = async (c: C) => (await c.req.json().catch(() => null) ?? {}) as Record<string, unknown>;
const byLogin = (c: C, login: string) => c.env.DB.prepare("SELECT * FROM account WHERE login = ?").bind(login).first<AccountRow>();
const progressOf = ({ progress }: Pick<AccountRow, "progress">): Progress => ({ ...emptyProgress(), ...JSON.parse(progress) as Partial<Progress> });

/** Guesses are held back both for one place trying one account and for many places trying it together. */
const guessing = async (c: C, login: string) =>
  await rateLimited(c, "login", 10, QUARTER, `${login}:${c.req.header("cf-connecting-ip") ?? "local"}`)
  || await rateLimited(c, "login-ip", 60, QUARTER) || await rateLimited(c, "login-all", 60, QUARTER, login);

async function member(c: C, row: AccountRow): Promise<Member> {
  const [me, player] = await Promise.all([playerId(c), c.env.DB.prepare("SELECT name FROM ranking_player WHERE owner = ?").bind(row.owner).first<{ name: string }>()]);
  return { login: row.login, nickname: player?.name ?? null, linked: me === row.owner, progress: progressOf(row) };
}

/** An account without a nickname takes over the one this browser holds, unless that belongs to another account. */
async function adoptNickname(c: C, owner: string) {
  const me = await playerId(c);
  if (me && me !== owner) await c.env.DB.prepare(`UPDATE ranking_player SET owner = ?1 WHERE owner = ?2
    AND NOT EXISTS (SELECT 1 FROM ranking_player WHERE owner = ?1) AND NOT EXISTS (SELECT 1 FROM account WHERE owner = ?2)`).bind(owner, me).run();
}

async function welcome(c: C, row: AccountRow, code?: string) {
  await adoptNickname(c, row.owner);
  return c.json({ token: await openSession(c.env.DB, row.id), code, member: await member(c, row) });
}

account.post("/signup", async c => {
  const { login: wanted, password } = await body(c);
  const login = cleanLogin(wanted), me = await playerId(c);
  if (!me) return bad(c, RELOAD);
  if (!login) return bad(c, LOGIN_RULE);
  const problem = passwordProblem(password, login);
  if (problem) return bad(c, problem);
  if (await rateLimited(c, "signup", 20, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
  const id = crypto.randomUUID(), code = newCode();
  // A browser that already belongs to an account leaves its nickname with that account.
  const row = await c.env.DB.prepare(`INSERT INTO account (id, login, password, recovery, owner)
    SELECT ?1, ?2, ?3, ?4, CASE WHEN EXISTS (SELECT 1 FROM account WHERE owner = ?5) THEN 'account:' || ?1 ELSE ?5 END
    WHERE true ON CONFLICT DO NOTHING RETURNING *`).bind(id, login, await hashPassword(password as string), await hashSecret(cleanRecoveryCode(code)), me).first<AccountRow>();
  return row ? welcome(c, row, code) : bad(c, "이미 있는 아이디예요. 다른 아이디를 적어 주세요", 409);
});

account.post("/login", async c => {
  const { login: sent, password } = await body(c);
  const login = cleanLogin(sent);
  if (login && await guessing(c, login)) return bad(c, WAIT, 429);
  const row = login ? await byLogin(c, login) : null;
  const right = await checkPassword(row?.password, password);
  return row && right ? welcome(c, row) : bad(c, "아이디나 비밀번호가 맞지 않아요", 403);
});

/** A new password ends every session and replaces the recovery code. */
async function renew(c: C, row: AccountRow, password: string) {
  const code = newCode();
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE account SET password = ?2, recovery = ?3 WHERE id = ?1").bind(row.id, await hashPassword(password), await hashSecret(cleanRecoveryCode(code))),
    c.env.DB.prepare("DELETE FROM account_session WHERE account = ?").bind(row.id),
  ]);
  return welcome(c, row, code);
}

account.post("/recover", async c => {
  const { login: sent, code, password } = await body(c);
  const login = cleanLogin(sent);
  const wrong = "아이디나 복구 코드가 맞지 않아요";
  if (!login) return bad(c, wrong, 403);
  if (await guessing(c, login)) return bad(c, WAIT, 429);
  const problem = passwordProblem(password, login);
  if (problem) return bad(c, problem);
  const row = await byLogin(c, login);
  if (!await checkSecret(row?.recovery ?? "nobody:", cleanRecoveryCode(code)) || !row) return bad(c, wrong, 403);
  return renew(c, row, password as string);
});

account.get("/me", async c => {
  const row = await signedIn(c);
  return row ? c.json(await member(c, row)) : bad(c, SIGN_IN, 401);
});

account.post("/password", async c => {
  const row = await signedIn(c), { password, next } = await body(c);
  if (!row) return bad(c, SIGN_IN, 401);
  if (await guessing(c, row.login)) return bad(c, WAIT, 429);
  if (!await checkPassword(row.password, password)) return bad(c, "지금 비밀번호가 맞지 않아요", 403);
  const problem = passwordProblem(next, row.login);
  return problem ? bad(c, problem) : renew(c, row, next as string);
});

account.post("/logout", async c => {
  const token = await sessionHash(c), { everywhere } = await body(c);
  if (token) await c.env.DB.prepare(everywhere === true ? "DELETE FROM account_session WHERE account = (SELECT account FROM account_session WHERE token = ?)" : "DELETE FROM account_session WHERE token = ?").bind(token).run();
  return c.json({ ok: true });
});

account.post("/delete", async c => {
  const row = await signedIn(c), { password } = await body(c);
  if (!row) return bad(c, SIGN_IN, 401);
  if (await guessing(c, row.login)) return bad(c, WAIT, 429);
  if (!await checkPassword(row.password, password)) return bad(c, "비밀번호가 맞지 않아요", 403);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM account_session WHERE account = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM account_game WHERE account = ?").bind(row.id),
    c.env.DB.prepare("UPDATE ranking_player SET owner = NULL WHERE owner = ?").bind(row.owner),
    c.env.DB.prepare("DELETE FROM account WHERE id = ?").bind(row.id),
  ]);
  return c.json({ ok: true });
});

account.post("/games", async c => {
  const { games: sent } = await body(c);
  if (!Array.isArray(sent) || sent.length > 20) return bad(c, RELOAD);
  const first = await signedIn(c);
  if (!first) return bad(c, SIGN_IN, 401);
  if (await rateLimited(c, "award-games", 300, 600, first.id)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
  // One that could not have been played is dropped quietly, so it never holds up the rest.
  const games = new Map(sent.map(value => parseGame(value)).filter(game => game !== undefined).sort((a, b) => b.at - a.at).map(game => [gameKey(game), game]));
  const db = c.env.DB, keys = JSON.stringify([...games.keys()]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const [rows, seen] = await db.batch([
      db.prepare("SELECT * FROM account WHERE id = ?").bind(first.id),
      db.prepare("SELECT id FROM account_game WHERE account = ?1 AND id IN (SELECT value FROM json_each(?2))").bind(first.id, keys),
    ]);
    const row = rows!.results[0] as AccountRow | undefined;
    if (!row) return bad(c, SIGN_IN, 401);
    const counted = new Set((seen!.results as { id: string }[]).map(({ id }) => id));
    const fresh = [...games].filter(([key]) => !counted.has(key)).map(([, game]) => game).reverse();
    const before = progressOf(row);
    if (!fresh.length) return c.json({ progress: before, gained: [] });
    const progress = fresh.reduce(applyGame, before);
    // Two devices finishing at once: whoever writes second starts over from what the first one left.
    const stamp = crypto.randomUUID();
    const [saved] = await db.batch([
      db.prepare("UPDATE account SET progress = ?3, stamp = ?4 WHERE id = ?1 AND stamp = ?2").bind(row.id, row.stamp, JSON.stringify(progress), stamp),
      db.prepare("INSERT OR IGNORE INTO account_game (account, id) SELECT ?1, value FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM account WHERE id = ?1 AND stamp = ?3)").bind(row.id, keys, stamp),
    ]);
    if (saved!.meta.changes) return c.json({ progress, gained: gainedAwards(before, progress) });
  }
  return bad(c, "잠시 뒤 다시 시도해 주세요", 409);
});

export default account;
