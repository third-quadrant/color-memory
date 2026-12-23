import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { boardId, cleanNickname, gradeRun, nicknameKey, parseBoard, rankableDay, type Ranking, type RankingRow, type Submitted } from "../src/lib/color-ranking";
import { type Bindings, bad, rateLimited, sha256 } from "./lib";

type C = Context<{ Bindings: Bindings }>;
const ranking = new Hono<{ Bindings: Bindings }>();

// The GitHub Pages copy of the game uses this ranking from its own address.
ranking.use("*", cors({
  origin: "https://third-quadrant.github.io",
  allowMethods: ["GET", "POST"],
  allowHeaders: ["content-type", "x-player-key"],
  maxAge: 86400,
}));

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The browser's random key, stored only as a hash. Whoever holds it owns the nickname. */
async function owner(c: C) {
  const key = c.req.header("x-player-key") ?? "";
  return UUID.test(key) ? sha256(key) : undefined;
}

// One row per nickname: its best run, earlier runs first on a tie.
const RANKED = `WITH best AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY name_key ORDER BY points DESC, created_at, id) AS pick FROM ranking_run WHERE board = ?1
), ranked AS (
  SELECT p.name_key, p.name, p.owner, b.points, b.rounds, ROW_NUMBER() OVER (ORDER BY b.points DESC, b.created_at, b.id) AS rank
  FROM best b JOIN ranking_player p ON p.name_key = b.name_key WHERE b.pick = 1
)`;

/** Take a free nickname and let go of the previous one. False when another browser holds it. */
async function claim(db: D1Database, name: string, me: string) {
  const key = nicknameKey(name);
  const [taken] = await db.batch([
    db.prepare(`INSERT INTO ranking_player (name_key, name, owner) VALUES (?1, ?2, ?3)
      ON CONFLICT(name_key) DO UPDATE SET name = excluded.name, owner = excluded.owner, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE ranking_player.owner IS NULL OR ranking_player.owner = excluded.owner`).bind(key, name, me),
    db.prepare(`UPDATE ranking_player SET owner = NULL WHERE owner = ?2 AND name_key <> ?1
      AND EXISTS (SELECT 1 FROM ranking_player WHERE name_key = ?1 AND owner = ?2)`).bind(key, me),
  ]);
  return taken!.meta.changes > 0;
}

const NAME_RULE = "닉네임은 2~10자의 글자와 숫자로 적어 주세요";
const NAME_TAKEN = "이미 다른 사람이 쓰는 닉네임이에요";

ranking.get("/", async c => {
  const board = parseBoard(c.req.query("board") ?? "");
  if (!board) return bad(c, "없는 랭킹이에요", 404);
  const me = await owner(c) ?? "";
  const [rows, player] = await c.env.DB.batch([
    c.env.DB.prepare(`${RANKED} SELECT rank, name, points, rounds, owner IS ?2 AS mine FROM ranked WHERE rank <= 20 OR owner = ?2 ORDER BY rank`).bind(boardId(board), me),
    c.env.DB.prepare("SELECT name FROM ranking_player WHERE owner = ?").bind(me),
  ]);
  const body: Ranking = {
    nickname: (player!.results[0] as { name: string } | undefined)?.name ?? null,
    rows: (rows!.results as (Omit<RankingRow, "mine"> & { mine: number })[]).map(row => ({ ...row, mine: !!row.mine })),
  };
  return c.json(body);
});

ranking.post("/name", async c => {
  const me = await owner(c);
  const body = await c.req.json().catch(() => null) as { nickname?: unknown } | null;
  const nickname = cleanNickname(body?.nickname);
  if (!me) return bad(c, "새로고침한 뒤 다시 시도해 주세요");
  if (!nickname) return bad(c, NAME_RULE);
  if (await rateLimited(c, "ranking-name", 60, 600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
  if (!await claim(c.env.DB, nickname, me)) return bad(c, NAME_TAKEN, 409);
  return c.json({ nickname });
});

ranking.post("/runs", async c => {
  const me = await owner(c);
  const body = await c.req.json().catch(() => null) as { id?: unknown; board?: unknown; nickname?: unknown; moves?: unknown } | null;
  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : undefined;
  const board = typeof body?.board === "string" ? parseBoard(body.board) : undefined;
  if (!me || !id || !board) return bad(c, "새로고침한 뒤 다시 시도해 주세요");
  const nickname = cleanNickname(body?.nickname);
  if (!nickname) return bad(c, NAME_RULE);
  if (board.kind === "daily" && !rankableDay(board.day)) return bad(c, "이 날짜의 랭킹은 끝났어요", 409);
  if (await rateLimited(c, "ranking-run", 200, 600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
  const score = gradeRun(board, body?.moves);
  if (!score) return bad(c, "올릴 수 없는 기록이에요");
  if (!await claim(c.env.DB, nickname, me)) return bad(c, NAME_TAKEN, 409);

  const key = nicknameKey(nickname);
  // Handing the same game in again under another nickname moves it instead of counting twice.
  // The daily challenge keeps only the first game of each nickname.
  const saved = await c.env.DB.prepare(`INSERT INTO ranking_run (id, board, name_key, owner, points, rounds) SELECT ?1, ?2, ?3, ?4, ?5, ?6
    WHERE ?7 = 0 OR NOT EXISTS (SELECT 1 FROM ranking_run WHERE board = ?2 AND name_key = ?3 AND id <> ?1)
    ON CONFLICT(id) DO UPDATE SET name_key = excluded.name_key WHERE ranking_run.owner = excluded.owner AND ranking_run.board = excluded.board`)
    .bind(id, boardId(board), key, me, score.points, score.rounds, board.kind === "daily" ? 1 : 0).run();
  const row = await c.env.DB.prepare(`${RANKED} SELECT rank, points FROM ranked WHERE name_key = ?2`).bind(boardId(board), key).first<{ rank: number; points: number }>();
  const result: Submitted = { nickname, rank: row?.rank ?? null, points: row?.points ?? null, kept: saved.meta.changes === 0 };
  return c.json(result);
});

export default ranking;
