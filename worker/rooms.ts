import { Hono, type Context } from "hono";
import { BOT_NAMES, botAttackMs, botGuess, botItems, botThinkMs, countHints, parseBotLevel, seededRandom, type BotLevel } from "../src/lib/color-bot";
import { makeTarget, type Hsl } from "../src/lib/color-game";
import { ITEM_IDS, oncePerRound, signatureClash, type ItemId } from "../src/lib/color-items";
import { cleanNickname, parseColor } from "../src/lib/color-ranking";
import {
  COUNTDOWN_MS, GRACE_MS, LAST_ROUND, MAX_ATTACKS, MAX_PLAYERS, REVEAL_MS, earnedCounts, isAttack, isHelper, parseRoomCode, parseSettings, rollHand, roomDeadline, roomExposure, roomPoints,
  type AttackId, type GuardId, type HandId, type RoomSettings, type RoomState,
} from "../src/lib/color-room";
import { shownAccuracy } from "../src/lib/color-survival";
import { closerColor, evaluateColor } from "../src/lib/perceptual-color";
import { type Bindings, bad, pagesCors, playerId, rateLimited } from "./lib";
import { checkName } from "./name-check";

type C = Context<{ Bindings: Bindings }>;
type RoomRow = Omit<RoomSettings, "items"> & { code: string; items: number; status: RoomState["status"]; game: number; round: number; targets: string; starts_at: number; reveal_at: number | null };
type PlayerRow = { id: string; seat: number; name: string; hand: string; used: string | null; ready: string | null; seen_at: number };
type GuessRow = { round: number; seat: number; guess: string; item: string | null; shown: number; points: number };
type AttackRow = { round: number; from_seat: number; to_seat: number; item: AttackId; blocked?: boolean };
type GuardRow = { round: number; seat: number };
type Loaded = { now: number; room: RoomRow; players: PlayerRow[]; guesses: GuessRow[]; attacks: AttackRow[]; guards: GuardRow[]; me?: PlayerRow; changed: boolean };
/** What a move writes. With `failed`, the first write has to change something. */
type Writes = { writes: D1PreparedStatement[]; failed?: string };

const rooms = new Hono<{ Bindings: Bindings }>();
rooms.use("*", pagesCors);

const DAY = 86_400_000;
const PRESENT_MS = 15_000;
const SEEN_EVERY_MS = 4000;
const RELOAD = "새로고침한 뒤 다시 시도해 주세요";
const NO_ROOM = "없는 방이에요. 코드를 다시 확인해 주세요";
const MOVED_ON = "이미 다음으로 넘어갔어요";

const without = (hand: readonly HandId[], id: HandId) => hand.filter((_, index) => index !== hand.indexOf(id));
// A real player's id is a hash, so it can never look like this.
const botId = (level: BotLevel) => `bot:${level}:${crypto.randomUUID()}`;
const botLevel = ({ id }: PlayerRow) => id.startsWith("bot:") ? parseBotLevel(id.split(":")[1]) : undefined;
const present = (player: PlayerRow, now: number) => !!botLevel(player) || now - player.seen_at < PRESENT_MS;
const mark = ({ game, round }: RoomRow) => `${game}:${round}`;
// Items used in one round are kept as one comma-separated text.
const listItems = (text: string | null | undefined) => (text ? text.split(",") : []) as ItemId[];
const usedNow = (player: PlayerRow, room: RoomRow) => player.used?.startsWith(`${mark(room)}:`) ? listItems(player.used.split(":")[2]) : [];
// The first one still here runs the room, so it never gets stuck when somebody leaves.
const hostOf = ({ players, now }: Loaded) => {
  const people = players.filter(player => !botLevel(player));
  return (people.find(player => present(player, now)) ?? people[0])?.seat ?? 0;
};

const suffered = (attacks: readonly AttackRow[], round: number, seat: number) =>
  attacks.filter(attack => attack.round === round && attack.to_seat === seat && !attack.blocked).map(attack => attack.item);

/** Varnish is kept among the hindrances, sent by a player to themselves. It stops whichever came first. */
function sortAttacks(rows: readonly (Omit<AttackRow, "item"> & { item: AttackId | GuardId })[]) {
  const guards: GuardRow[] = rows.filter(row => row.item === "varnish").map(row => ({ round: row.round, seat: row.to_seat }));
  const attacks = rows.filter((row): row is AttackRow => row.item !== "varnish");
  const first = (row: AttackRow) => attacks.find(other => other.round === row.round && other.to_seat === row.to_seat) === row;
  return { guards, attacks: attacks.map(row => ({ ...row, blocked: first(row) && guards.some(guard => guard.round === row.round && guard.seat === row.to_seat) })) };
}

function turn({ room, guesses, attacks }: Loaded, seat: number) {
  const mine = suffered(attacks, room.round, seat);
  const exposed = guesses.some(guess => guess.round === room.round - 1 && guess.seat === seat && listItems(guess.item).includes("exposure"));
  const exposure = roomExposure(room.round, exposed, mine);
  return { exposure, deadline: roomDeadline(room.starts_at, exposure, mine) };
}

/** Reads the room, right after `writes` in the same trip to the database. `changed` tells whether the first of them did anything. */
async function load(db: D1Database, code: string, me: string, writes: readonly D1PreparedStatement[] = []): Promise<Loaded | undefined> {
  const now = Date.now();
  const inGame = "room = ?1 AND game = (SELECT game FROM room WHERE code = ?1)";
  const results = await db.batch([
    ...writes,
    db.prepare("UPDATE room_player SET seen_at = ?3 WHERE room = ?1 AND id = ?2 AND seen_at < ?4").bind(code, me, now, now - SEEN_EVERY_MS),
    db.prepare("SELECT * FROM room WHERE code = ?").bind(code),
    db.prepare("SELECT * FROM room_player WHERE room = ? ORDER BY seat").bind(code),
    db.prepare(`SELECT * FROM room_guess WHERE ${inGame} ORDER BY round, seat`).bind(code),
    db.prepare(`SELECT * FROM room_attack WHERE ${inGame} ORDER BY round, rowid`).bind(code),
  ]);
  const [, room, players, guesses, attacks] = results.slice(writes.length);
  const row = room!.results[0] as RoomRow | undefined;
  if (!row) return;
  const list = players!.results as PlayerRow[];
  return { now, room: row, players: list, guesses: guesses!.results as GuessRow[], ...sortAttacks(attacks!.results as AttackRow[]), me: list.find(player => player.id === me), changed: results[0]!.meta.changes > 0 };
}

const nextSeat = `1 + MAX(COALESCE((SELECT MAX(seat) FROM room_player WHERE room = ?1), 0),
  COALESCE((SELECT MAX(seat) FROM room_guess WHERE room = ?1 AND game = (SELECT game FROM room WHERE code = ?1)), 0))`;

// The name is picked inside the statement, so bots added at the same moment never want the same one.
const addBot = (db: D1Database, code: string, level: BotLevel, wanted?: unknown) =>
  db.prepare(`INSERT INTO room_player (room, id, seat, name, seen_at) SELECT ?1, ?2, ${nextSeat}, value, 0 FROM json_each(?3)
    WHERE value NOT IN (SELECT name FROM room_player WHERE room = ?1) AND (SELECT COUNT(*) FROM room_player WHERE room = ?1) < ?4
      AND EXISTS (SELECT 1 FROM room WHERE code = ?1 AND status = 'lobby')
    ORDER BY value = ?5 DESC, RANDOM() LIMIT 1`).bind(code, botId(level), JSON.stringify(BOT_NAMES), MAX_PLAYERS, typeof wanted === "string" ? wanted : "");

const addPerson = (db: D1Database, code: string, me: string, name: string, now: number) =>
  db.prepare(`INSERT OR IGNORE INTO room_player (room, id, seat, name, seen_at) SELECT ?1, ?2, ${nextSeat}, ?3, ?4
    WHERE (SELECT COUNT(*) FROM room_player WHERE room = ?1) < ?5 AND EXISTS (SELECT 1 FROM room WHERE code = ?1 AND status <> 'playing')`).bind(code, me, name, now, MAX_PLAYERS);

const peopleHere = ({ players, now }: Loaded) => players.filter(player => !botLevel(player) && present(player, now));

const SAME_ROUND = "EXISTS (SELECT 1 FROM room WHERE code = ?1 AND game = ?2 AND round = ?3 AND status = 'playing'";

function saveGuess(db: D1Database, room: RoomRow, seat: number, color: Hsl, items: readonly ItemId[]) {
  const shown = shownAccuracy(evaluateColor(room.mode, (JSON.parse(room.targets) as Hsl[])[room.round - 1]!, color));
  return db.prepare(`INSERT OR IGNORE INTO room_guess (room, game, round, seat, guess, item, shown, points) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE ${SAME_ROUND} AND reveal_at IS NULL)`)
    .bind(room.code, room.game, room.round, seat, JSON.stringify(color), items.join() || null, shown, roomPoints(shown, items));
}

// Counts only while the sender still holds the hand it was chosen from, so one item cannot be sent twice.
const saveAttack = (db: D1Database, room: RoomRow, from: PlayerRow, to: number, item: AttackId) =>
  db.prepare(`INSERT OR IGNORE INTO room_attack (room, game, round, from_seat, to_seat, item) SELECT ?1, ?2, ?3 + 1, ?4, ?5, ?6 WHERE ${SAME_ROUND} AND reveal_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM room_attack WHERE room = ?1 AND game = ?2 AND round = ?3 + 1 AND to_seat = ?5 AND item = ?6)
    AND (SELECT COUNT(*) FROM room_attack WHERE room = ?1 AND game = ?2 AND round = ?3 + 1 AND to_seat = ?5 AND item <> 'varnish') < ?7
    AND EXISTS (SELECT 1 FROM room_player WHERE room = ?1 AND id = ?8 AND hand = ?9)`)
    .bind(room.code, room.game, room.round, from.seat, to, item, MAX_ATTACKS, from.id, from.hand);

const saveGuard = (db: D1Database, room: RoomRow, player: PlayerRow) =>
  db.prepare(`INSERT OR IGNORE INTO room_attack (room, game, round, from_seat, to_seat, item) SELECT ?1, ?2, ?3 + 1, ?4, ?4, 'varnish' WHERE ${SAME_ROUND} AND reveal_at IS NOT NULL)
    AND EXISTS (SELECT 1 FROM room_player WHERE room = ?1 AND id = ?5 AND hand = ?6)`)
    .bind(room.code, room.game, room.round, player.seat, player.id, player.hand);

/** Bots move when their time comes, or at once when they are all the people are waiting for. */
/** The same roll every time it is asked for, so the second card on offer needs no storing. */
const dealt = (room: RoomRow, seat: number, count: number) => rollHand(room.mode, count, seededRandom(`${room.code}:${mark(room)}:${room.starts_at}:${room.targets}:deal:${seat}`));
function pairOf({ room, players, guesses }: Loaded, seat: number) {
  if (!room.items || room.status !== "playing" || room.reveal_at === null || room.round >= LAST_ROUND) return;
  const counts = earnedCounts(players.map(player => guesses.find(guess => guess.round === room.round && guess.seat === player.seat)?.shown));
  return counts[players.findIndex(player => player.seat === seat)] === 2 ? dealt(room, seat, 2) : undefined;
}

function botMoves(db: D1Database, loaded: Loaded): D1PreparedStatement[] {
  const { room, players, guesses, attacks, guards, now } = loaded;
  const people = peopleHere(loaded);
  const chance = (what: string, seat: number) => seededRandom(`${room.code}:${mark(room)}:${room.starts_at}:${what}:${seat}`);
  const moves: D1PreparedStatement[] = [];

  if (room.reveal_at === null) {
    const guessed = (seat: number) => guesses.some(guess => guess.round === room.round && guess.seat === seat);
    const waiting = people.length > 0 && people.every(player => guessed(player.seat));
    const target = (JSON.parse(room.targets) as Hsl[])[room.round - 1]!;
    for (const bot of players) {
      const level = botLevel(bot);
      if (!level || guessed(bot.seat)) continue;
      const random = chance("guess", bot.seat);
      const hit = suffered(attacks, room.round, bot.seat);
      if (!waiting && now < room.starts_at + turn(loaded, bot.seat).exposure + botThinkMs(hit, random)) continue;
      const hand = JSON.parse(bot.hand) as HandId[];
      const items = botItems(level, hand.filter(isHelper), random);
      const guess = botGuess(level, {
        mode: room.mode, target, round: room.round, attacks: hit, illusion: room.variant === "illusion", hints: countHints(items),
        exposed: guesses.some(guess => guess.round === room.round - 1 && guess.seat === bot.seat && listItems(guess.item).includes("exposure")),
      }, random);
      moves.push(saveGuess(db, room, bot.seat, guess, items));
      if (items.length) moves.push(db.prepare("UPDATE room_player SET hand = ?3, used = ?4 WHERE room = ?1 AND id = ?2 AND hand = ?5").bind(room.code, bot.id, JSON.stringify(items.reduce<readonly HandId[]>(without, hand)), `${mark(room)}:${items.join()}`, bot.hand));
    }
    return moves;
  }

  if (!room.items || room.round >= LAST_ROUND) return moves;
  const waiting = people.length > 0 && people.every(player => player.ready === mark(room));
  const coming = attacks.filter(attack => attack.round === room.round + 1);
  const total = (seat: number) => guesses.reduce((sum, guess) => sum + (guess.seat === seat ? guess.points : 0), 0);
  for (const bot of players) {
    if (!botLevel(bot)) continue;
    const hand = JSON.parse(bot.hand) as HandId[];
    const held = coming.some(attack => attack.from_seat === bot.seat) ? [] : hand.filter(isAttack);
    const varnishing = hand.includes("varnish") && !guards.some(guard => guard.round === room.round + 1 && guard.seat === bot.seat) && coming.some(attack => attack.to_seat === bot.seat);
    const random = chance("attack", bot.seat);
    if ((!held.length && !varnishing) || (!waiting && now < room.reveal_at + botAttackMs(random))) continue;
    let left: readonly HandId[] = hand;
    for (const [index, item] of held.entries()) {
      if (index > 0 && random() > .7) continue;
      const open = players.filter(player => player.seat !== bot.seat && present(player, now)).filter(player => {
        const onPlayer = coming.filter(attack => attack.to_seat === player.seat);
        return onPlayer.length < MAX_ATTACKS && !onPlayer.some(attack => attack.item === item);
      }).sort((a, b) => total(b.seat) - total(a.seat));
      // Half the time it goes for whoever is ahead.
      const to = random() < .5 ? open[0] : open[Math.floor(random() * open.length)];
      if (!to) continue;
      coming.push({ round: room.round + 1, from_seat: bot.seat, to_seat: to.seat, item });
      left = without(left, item);
      moves.push(saveAttack(db, room, bot, to.seat, item));
    }
    if (varnishing) {
      left = without(left, "varnish");
      moves.push(saveGuard(db, room, bot));
    }
    if (left !== hand) moves.push(db.prepare("UPDATE room_player SET hand = ?3 WHERE room = ?1 AND id = ?2 AND hand = ?4").bind(room.code, bot.id, JSON.stringify(left), bot.hand));
  }
  return moves;
}

/** There is no timer on the server: whoever asks next moves the room along when its time has come. */
async function current(db: D1Database, code: string, me: string, writes?: readonly D1PreparedStatement[]): Promise<Loaded | undefined> {
  let loaded = await load(db, code, me, writes);
  if (!loaded || loaded.room.status !== "playing") return loaded;
  const { changed } = loaded;
  const after = async (next: readonly D1PreparedStatement[]) => {
    const result = await load(db, code, me, next);
    return result && { ...result, changed };
  };
  const moves = botMoves(db, loaded);
  if (moves.length) {
    const before = mark(loaded.room), revealed = loaded.room.reveal_at;
    loaded = await after(moves);
    // Somebody else's request already moved the room on.
    if (!loaded || loaded.room.status !== "playing" || mark(loaded.room) !== before || loaded.room.reveal_at !== revealed) return loaded;
  }
  const { room, players, guesses, now } = loaded;
  const here = peopleHere(loaded);
  const guessOf = (seat: number) => guesses.find(guess => guess.round === room.round && guess.seat === seat);

  if (room.reveal_at === null) {
    const everyone = here.length > 0 && players.every(player => guessOf(player.seat) || !present(player, now));
    if (!everyone && now <= Math.max(...players.map(player => turn(loaded, player.seat).deadline)) + GRACE_MS) return loaded;
    // Only the request whose token sticks hands out items.
    const token = crypto.randomUUID();
    const counts = earnedCounts(players.map(player => guessOf(player.seat)?.shown));
    return after([
      db.prepare("UPDATE room SET reveal_at = ?4, token = ?5 WHERE code = ?1 AND game = ?2 AND round = ?3 AND status = 'playing' AND reveal_at IS NULL").bind(code, room.game, room.round, now, token),
      ...(room.items && room.round < LAST_ROUND ? players.flatMap((player, index) => counts[index]
        ? [db.prepare("UPDATE room_player SET hand = ?3 WHERE room = ?1 AND id = ?2 AND EXISTS (SELECT 1 FROM room WHERE code = ?1 AND token = ?4)")
          .bind(code, player.id, JSON.stringify([...JSON.parse(player.hand) as HandId[], dealt(room, player.seat, 1)[0]!]), token)] : []) : []),
    ]);
  }

  if (now < room.reveal_at + REVEAL_MS && !(here.length > 0 && here.every(player => player.ready === mark(room)))) return loaded;
  const targets = JSON.parse(room.targets) as Hsl[];
  const same = "WHERE code = ?1 AND game = ?2 AND round = ?3 AND status = 'playing' AND reveal_at IS NOT NULL";
  return after([room.round >= LAST_ROUND
    ? db.prepare(`UPDATE room SET status = 'over' ${same}`).bind(code, room.game, room.round)
    : db.prepare(`UPDATE room SET round = round + 1, targets = ?4, starts_at = ?5, reveal_at = NULL ${same}`)
      .bind(code, room.game, room.round, JSON.stringify([...targets, makeTarget(room.mode, targets.at(-1))]), now + COUNTDOWN_MS)]);
}

function view(loaded: Loaded): RoomState {
  const { room, players, guesses, attacks, guards, me, now } = loaded;
  const targets = JSON.parse(room.targets) as Hsl[];
  const playing = room.status === "playing";
  const revealed = playing && room.reveal_at !== null;
  const shownRounds = playing && !revealed ? room.round - 1 : room.round;
  return {
    code: room.code, now, status: room.status, mode: room.mode, variant: room.variant, items: !!room.items, game: room.game, round: room.round,
    startsAt: room.starts_at, revealed, nextAt: (room.reveal_at ?? 0) + REVEAL_MS,
    target: playing ? targets[room.round - 1] : undefined,
    host: hostOf(loaded),
    players: players.map(player => ({
      seat: player.seat, name: player.name, bot: botLevel(player), present: present(player, now), hand: (JSON.parse(player.hand) as HandId[]).length,
      submitted: guesses.some(guess => guess.round === room.round && guess.seat === player.seat), ready: player.ready === mark(room),
    })),
    rounds: room.status === "lobby" ? [] : targets.slice(0, shownRounds).map((target, index) => ({
      target,
      guesses: guesses.filter(guess => guess.round === index + 1).map(({ seat, guess, item, shown, points }) => ({ seat, guess: JSON.parse(guess) as Hsl, items: listItems(item), shown, points })),
    })),
    attacks: attacks.map(({ round, from_seat, to_seat, item, blocked }) => ({ round, from: from_seat, to: to_seat, item, blocked })),
    guards,
    me: me && {
      seat: me.seat, hand: JSON.parse(me.hand) as HandId[], pair: pairOf(loaded, me.seat), used: usedNow(me, room), ...turn(loaded, me.seat),
      guess: guesses.filter(guess => guess.round === room.round && guess.seat === me.seat).map(guess => JSON.parse(guess.guess) as Hsl)[0],
    },
  };
}

const body = async (c: C) => (await c.req.json().catch(() => null) ?? {}) as Record<string, unknown>;

async function answer(c: C, code: string, me: string) {
  const loaded = await current(c.env.DB, code, me);
  return loaded ? c.json(view(loaded)) : bad(c, NO_ROOM, 404);
}

/** Runs one player's move against the room as it stands, then answers with the room after it. */
const move = (act: (c: C, loaded: Loaded & { me: PlayerRow }, input: Record<string, unknown>) => string | Writes | void) => async (c: C) => {
  const me = await playerId(c);
  const code = parseRoomCode(c.req.param("code") ?? "");
  if (!me || !code) return bad(c, RELOAD);
  const loaded = await current(c.env.DB, code, me);
  if (!loaded) return bad(c, NO_ROOM, 404);
  if (!loaded.me) return bad(c, "먼저 방에 들어와 주세요", 403);
  const result = act(c, { ...loaded, me: loaded.me }, await body(c));
  if (typeof result === "string") return bad(c, result, 409);
  const after = result ? await current(c.env.DB, code, me, result.writes) : loaded;
  if (!after) return bad(c, NO_ROOM, 404);
  return result?.failed && !after.changed ? bad(c, result.failed, 409) : c.json(view(after));
};

rooms.post("/", async c => {
  const input = await body(c);
  const settings = parseSettings(input);
  const bots = (Array.isArray(input.bots) ? input.bots : []).slice(0, MAX_PLAYERS - 1).map(parseBotLevel).filter(level => level !== undefined);
  const me = await playerId(c);
  if (!me || !settings) return bad(c, RELOAD);
  if (await rateLimited(c, "room", 60, 600)) return bad(c, "잠시 뒤 다시 만들어 주세요", 429);
  const wanted = cleanNickname(input.name);
  // Without a usable name the room still opens and asks for one.
  const name = wanted && await checkName(c, wanted) === "ok" ? wanted : undefined;
  const db = c.env.DB, now = Date.now(), old = "(SELECT code FROM room WHERE created_at < ?1)";
  // Nobody has to wait for yesterday's rooms to be cleared.
  c.executionCtx.waitUntil(db.batch([
    ...["room_attack", "room_guess", "room_player"].map(table => db.prepare(`DELETE FROM ${table} WHERE room IN ${old}`).bind(now - DAY)),
    db.prepare("DELETE FROM room WHERE created_at < ?1").bind(now - DAY),
  ]));
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = [...crypto.getRandomValues(new Uint8Array(5))].map(byte => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[byte % 31]).join("");
    try {
      // A code already in use fails the whole batch, so nobody lands in somebody else's room.
      await db.batch([
        db.prepare("INSERT INTO room (code, mode, variant, items, created_at) VALUES (?, ?, ?, ?, ?)").bind(code, settings.mode, settings.variant, settings.items ? 1 : 0, now),
        ...(name ? [addPerson(db, code, me, name, now)] : []),
        ...bots.map(level => addBot(db, code, level)),
      ]);
      return c.json({ code }, 201);
    } catch (error) {
      if (!String(error).includes("UNIQUE")) throw error;
    }
  }
  return bad(c, "방을 만들지 못했어요. 다시 눌러 주세요", 409);
});

rooms.get("/:code", async c => {
  const code = parseRoomCode(c.req.param("code"));
  return code ? answer(c, code, await playerId(c) ?? "") : bad(c, NO_ROOM, 404);
});

rooms.post("/:code/join", async c => {
  const me = await playerId(c);
  const code = parseRoomCode(c.req.param("code"));
  const name = cleanNickname((await body(c)).name);
  if (!me || !code) return bad(c, RELOAD);
  if (!name) return bad(c, "이름은 2~10자의 글자와 숫자로 적어 주세요");
  const checked = await checkName(c, name);
  if (checked !== "ok") return checked === "busy" ? bad(c, "잠시 뒤 다시 시도해 주세요", 429) : bad(c, "쓸 수 없는 표현이 들어 있어요. 다른 이름을 적어 주세요");
  const loaded = await current(c.env.DB, code, me);
  if (!loaded) return bad(c, NO_ROOM, 404);
  if (loaded.me) return c.json(view(loaded));
  if (loaded.room.status === "playing") return bad(c, "게임이 끝나면 들어갈 수 있어요", 409);
  const db = c.env.DB;
  const gone = loaded.players.filter(player => !present(player, loaded.now));
  const staying = loaded.players.filter(player => present(player, loaded.now));
  if (staying.some(player => player.name.toLowerCase() === name.toLowerCase())) return bad(c, "방에 같은 이름이 있어요. 다른 이름을 적어 주세요", 409);
  // People come before bots: the newest bot gives up its place in a full room.
  const making = gone.length ? gone : staying.filter(player => botLevel(player)).slice(-1);
  const after = await current(db, code, me, [
    ...(loaded.players.length >= MAX_PLAYERS ? making.map(player => db.prepare("DELETE FROM room_player WHERE room = ?1 AND id = ?2 AND EXISTS (SELECT 1 FROM room WHERE code = ?1 AND status <> 'playing')").bind(code, player.id)) : []),
    addPerson(db, code, me, name, loaded.now),
  ]);
  return after?.me ? c.json(view(after)) : bad(c, `방이 가득 찼어요. ${MAX_PLAYERS}명까지 들어올 수 있어요`, 409);
});

rooms.post("/:code/leave", async c => {
  const me = await playerId(c);
  const code = parseRoomCode(c.req.param("code"));
  if (!me || !code) return bad(c, RELOAD);
  // Someone who leaves mid-game keeps their colors on the board but is no longer waited for.
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE room_player SET seen_at = 0 WHERE room = ?1 AND id = ?2").bind(code, me),
    c.env.DB.prepare("DELETE FROM room_player WHERE room = ?1 AND id = ?2 AND EXISTS (SELECT 1 FROM room WHERE code = ?1 AND status = 'lobby')").bind(code, me),
  ]);
  return c.json({ ok: true });
});

rooms.post("/:code/settings", move((c, loaded, input) => {
  const settings = parseSettings(input);
  if (!settings || loaded.me.seat !== hostOf(loaded)) return "방장만 바꿀 수 있어요";
  return { writes: [c.env.DB.prepare("UPDATE room SET mode = ?2, variant = ?3, items = ?4 WHERE code = ?1 AND status = 'lobby'").bind(loaded.room.code, settings.mode, settings.variant, settings.items ? 1 : 0)] };
}));

rooms.post("/:code/bot", move((c, loaded, input) => {
  const level = parseBotLevel(input.level);
  if (!level || loaded.me.seat !== hostOf(loaded)) return "방장만 봇을 넣을 수 있어요";
  return { writes: [addBot(c.env.DB, loaded.room.code, level, input.name)], failed: "지금은 봇을 더 넣을 수 없어요" };
}));

rooms.post("/:code/unbot", move((c, loaded, { seat }) => {
  const bot = loaded.players.find(player => player.seat === seat && botLevel(player));
  if (loaded.me.seat !== hostOf(loaded)) return "방장만 봇을 뺄 수 있어요";
  if (bot) return { writes: [c.env.DB.prepare("DELETE FROM room_player WHERE room = ?1 AND id = ?2 AND EXISTS (SELECT 1 FROM room WHERE code = ?1 AND status = 'lobby')").bind(loaded.room.code, bot.id)] };
}));

rooms.post("/:code/start", move((c, loaded) => {
  const { room, players, now, me } = loaded;
  if (me.seat !== hostOf(loaded)) return "방장만 시작할 수 있어요";
  if (room.status !== "lobby") return;
  const gone = players.filter(player => !present(player, now));
  if (players.length - gone.length < 2) return "두 명 이상 모이면 시작할 수 있어요";
  const db = c.env.DB;
  return { writes: [
    ...gone.map(player => db.prepare("DELETE FROM room_player WHERE room = ? AND id = ?").bind(room.code, player.id)),
    db.prepare("UPDATE room_player SET hand = '[]' WHERE room = ?").bind(room.code),
    db.prepare("UPDATE room SET status = 'playing', game = game + 1, round = 1, targets = ?2, starts_at = ?3, reveal_at = NULL WHERE code = ?1 AND status = 'lobby'")
      .bind(room.code, JSON.stringify([makeTarget(room.mode)]), now + COUNTDOWN_MS),
  ] };
}));

rooms.post("/:code/lobby", move((c, loaded) => {
  if (loaded.me.seat !== hostOf(loaded)) return "방장만 다시 모을 수 있어요";
  return { writes: [c.env.DB.prepare("UPDATE room SET status = 'lobby' WHERE code = ? AND status = 'over'").bind(loaded.room.code)] };
}));

rooms.post("/:code/use", move((c, loaded, { round, item }) => {
  const { room, me, now, guesses } = loaded;
  const id = ITEM_IDS.find(known => known === item);
  const hand = JSON.parse(me.hand) as HandId[];
  if (round !== room.round || room.status !== "playing" || room.reveal_at !== null || now < room.starts_at || guesses.some(guess => guess.round === room.round && guess.seat === me.seat)) return MOVED_ON;
  const used = usedNow(me, room);
  if (!id || !hand.includes(id)) return "가지고 있지 않은 아이템이에요";
  if (oncePerRound(id) && used.includes(id)) return "이번 라운드에 이미 쓴 아이템이에요";
  if (signatureClash(id, used)) return "서명은 다른 아이템과 함께 쓸 수 없어요";
  return { failed: "아이템을 쓰지 못했어요. 다시 눌러 주세요", writes: [c.env.DB.prepare("UPDATE room_player SET hand = ?3, used = ?4 WHERE room = ?1 AND id = ?2 AND hand = ?5 AND used IS ?6")
    .bind(room.code, me.id, JSON.stringify(without(hand, id)), `${mark(room)}:${[...used, id].join()}`, me.hand, me.used)] };
}));

rooms.post("/:code/guess", move((c, loaded, { round, guess, other }) => {
  const { room, me, now } = loaded;
  const color = parseColor(guess);
  if (!color) return RELOAD;
  // Sent twice, or just after the round closed: the answer already tells the player where things stand.
  if (round !== room.round || room.status !== "playing" || room.reveal_at !== null) return;
  if (now < room.starts_at || now > turn(loaded, me.seat).deadline + GRACE_MS) return MOVED_ON;
  const used = usedNow(me, room);
  const second = used.includes("diptych") ? parseColor(other) : undefined;
  const { color: closer } = closerColor(room.mode, (JSON.parse(room.targets) as Hsl[])[room.round - 1]!, color, second);
  return { writes: [saveGuess(c.env.DB, room, me.seat, closer, used)] };
}));

rooms.post("/:code/attack", move((c, loaded, { round, item, to }) => {
  const { room, me, players, attacks } = loaded;
  const next = room.round + 1;
  const hand = JSON.parse(me.hand) as HandId[];
  if (round !== room.round || room.status !== "playing" || room.reveal_at === null || next > LAST_ROUND) return MOVED_ON;
  if (typeof item !== "string" || !isAttack(item) || !hand.includes(item)) return "가지고 있지 않은 아이템이에요";
  const target = players.find(player => player.seat === to && player.seat !== me.seat);
  if (!target) return "방에 없는 사람이에요";
  const coming = attacks.filter(attack => attack.round === next);
  const onTarget = coming.filter(attack => attack.to_seat === target.seat);
  if (onTarget.length >= MAX_ATTACKS) return "이미 방해를 두 개 받은 사람이에요";
  if (onTarget.some(attack => attack.item === item)) return "같은 방해를 이미 받은 사람이에요";
  const db = c.env.DB;
  return { failed: "방금 다른 방해가 먼저 들어갔어요", writes: [
    saveAttack(db, room, me, target.seat, item),
    db.prepare(`UPDATE room_player SET hand = ?3 WHERE room = ?1 AND id = ?2 AND hand = ?4
      AND EXISTS (SELECT 1 FROM room_attack WHERE room = ?1 AND game = ?5 AND round = ?6 AND from_seat = ?7 AND to_seat = ?8 AND item = ?9)`)
      .bind(room.code, me.id, JSON.stringify(without(hand, item)), me.hand, room.game, next, me.seat, target.seat, item),
  ] };
}));

rooms.post("/:code/varnish", move((c, { room, me, guards }, { round }) => {
  const next = room.round + 1;
  const hand = JSON.parse(me.hand) as HandId[];
  if (round !== room.round || room.status !== "playing" || room.reveal_at === null || next > LAST_ROUND) return MOVED_ON;
  if (!hand.includes("varnish")) return "가지고 있지 않은 아이템이에요";
  if (guards.some(guard => guard.round === next && guard.seat === me.seat)) return "다음 라운드에는 이미 발랐어요";
  const db = c.env.DB;
  return { failed: "아이템을 쓰지 못했어요. 다시 눌러 주세요", writes: [
    saveGuard(db, room, me),
    db.prepare(`UPDATE room_player SET hand = ?3 WHERE room = ?1 AND id = ?2 AND hand = ?4
      AND EXISTS (SELECT 1 FROM room_attack WHERE room = ?1 AND game = ?5 AND round = ?6 AND to_seat = ?7 AND item = 'varnish')`)
      .bind(room.code, me.id, JSON.stringify(without(hand, "varnish")), me.hand, room.game, next, me.seat),
  ] };
}));

// The first of two is already in hand, so running out of time keeps it. Choosing the other swaps them.
rooms.post("/:code/choose", move((c, loaded, { round, item }) => {
  const { room, me } = loaded;
  const pair = pairOf(loaded, me.seat);
  if (round !== room.round || !pair) return MOVED_ON;
  const hand = JSON.parse(me.hand) as HandId[];
  if (item !== pair[1] || !hand.includes(pair[0]!)) return "고를 수 없는 카드예요";
  return { failed: "카드를 고르지 못했어요. 다시 시도해 주세요", writes: [c.env.DB.prepare("UPDATE room_player SET hand = ?3 WHERE room = ?1 AND id = ?2 AND hand = ?4").bind(room.code, me.id, JSON.stringify([...without(hand, pair[0]!), pair[1]!]), me.hand)] };
}));

// Passing on the offer means putting the dealt card back.
rooms.post("/:code/discard", move((c, { room, me }, { round, items }) => {
  const hand = JSON.parse(me.hand) as HandId[];
  if (round !== room.round || room.status !== "playing" || room.reveal_at === null) return MOVED_ON;
  const left = Array.isArray(items) ? without(hand, items[0]) : hand;
  if (left.length === hand.length) return;
  return { failed: "카드를 내려놓지 못했어요. 다시 시도해 주세요", writes: [c.env.DB.prepare("UPDATE room_player SET hand = ?3 WHERE room = ?1 AND id = ?2 AND hand = ?4").bind(room.code, me.id, JSON.stringify(left), me.hand)] };
}));

rooms.post("/:code/ready", move((c, { room, me }, { round }) => {
  if (round !== room.round || room.reveal_at === null) return;
  return { writes: [c.env.DB.prepare("UPDATE room_player SET ready = ?3 WHERE room = ?1 AND id = ?2").bind(room.code, me.id, mark(room))] };
}));

export default rooms;
