import type { PoolClient } from "pg";
import { after } from "next/server";
import { query, tx } from "./db";
import { hashPassword, randomId, secureRng, verifyPassword } from "./auth";
import {
  applyAction,
  createGame,
  GameError,
  normalizeSettings,
  publicEvent,
  viewFor,
  type Action,
  type GameEvent,
  type GameSettings,
  type GameState,
  type PublicGameView,
} from "./durak";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface RoomPlayer {
  id: string;
  name: string;
  tokenHash: string;
  joinedAt: number;
}

export interface LogEntry extends GameEvent {
  playerName?: string;
  loserName?: string | null;
}

export interface LastResult {
  gameId: number;
  status: "finished" | "cancelled" | "abandoned";
  loserName: string | null;
  reason: string | null;
  endedAt: number;
}

export interface RoomState {
  players: RoomPlayer[];
  hostId: string | null;
  gameId: number | null;
  game: GameState | null;
  log: LogEntry[];
  lastResult: LastResult | null;
}

interface RoomRow {
  id: string;
  name: string;
  password_hash: string | null;
  settings: GameSettings;
  state: RoomState;
  presence: Record<string, number>;
  status: string;
  player_count: number;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const LOG_LIMIT = 60;
export const OFFLINE_AFTER_MS = 30_000;
const STALE_ROOM_HOURS = 6;

// ------------------------------------------------------------------ helpers

function cleanName(raw: unknown, fallback = "Player"): string {
  const s = String(raw ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 20);
  return s || fallback;
}

function uniqueName(name: string, players: RoomPlayer[]) {
  let n = name;
  let i = 2;
  while (players.some((p) => p.name.toLowerCase() === n.toLowerCase())) n = `${name} ${i++}`;
  return n;
}

function gameActive(state: RoomState) {
  return !!state.game && state.game.phase !== "finished";
}

function nameOf(state: RoomState, id: string | null | undefined) {
  if (!id) return undefined;
  return state.players.find((p) => p.id === id)?.name ?? "(left)";
}

async function lockRoom(c: PoolClient, id: string): Promise<RoomRow> {
  const res = await c.query<RoomRow>("SELECT * FROM rooms WHERE id = $1 FOR UPDATE", [id]);
  if (!res.rows[0]) throw new HttpError(404, "Room not found");
  return res.rows[0];
}

async function saveRoom(c: PoolClient, row: RoomRow) {
  const status = gameActive(row.state) ? "playing" : "waiting";
  await c.query(
    `UPDATE rooms SET state = $2, status = $3, player_count = $4, version = version + 1, updated_at = now()
     WHERE id = $1`,
    [row.id, JSON.stringify(row.state), status, row.state.players.length],
  );
}

function appendLog(state: RoomState, events: GameEvent[]) {
  for (const e of events) {
    const entry: LogEntry = { ...publicEvent(e), playerName: nameOf(state, e.playerId) };
    if (e.type === "game_end") entry.loserName = e.loser ? nameOf(state, e.loser) : null;
    state.log.push(entry);
  }
  if (state.log.length > LOG_LIMIT) state.log = state.log.slice(-LOG_LIMIT);
}

/** Persist events (with a full hand snapshot for the admin's hand history). */
async function recordEvents(c: PoolClient, gameId: number, roomState: RoomState, game: GameState, events: GameEvent[]) {
  if (!events.length) return;
  const values: unknown[] = [];
  const rows: string[] = [];
  const hands = JSON.stringify(game.hands);
  const table = JSON.stringify(game.table);
  for (const e of events) {
    const b = values.length;
    rows.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9})`);
    values.push(gameId, e.seq, e.type, e.playerId ?? null, nameOf(roomState, e.playerId) ?? null, JSON.stringify(e), hands, table, game.deck.length);
  }
  await c.query(
    `INSERT INTO game_events (game_id, seq, type, player_id, player_name, data, hands, table_state, deck_count)
     VALUES ${rows.join(", ")}`,
    values,
  );
  await c.query("UPDATE games SET move_count = $2 WHERE id = $1", [gameId, game.seq]);
}

/** Ends the current game early (leave / kick / admin cancel). */
async function stopGame(c: PoolClient, row: RoomRow, status: "cancelled" | "abandoned", reason: string) {
  const s = row.state;
  if (!s.gameId || !gameActive(s)) return;
  await c.query(
    `UPDATE games SET status = $2, end_reason = $3, ended_at = now() WHERE id = $1 AND status = 'playing'`,
    [s.gameId, status, reason],
  );
  s.lastResult = { gameId: s.gameId, status, loserName: null, reason, endedAt: Date.now() };
  s.game = null;
}

function removePlayer(row: RoomRow, playerId: string) {
  const s = row.state;
  s.players = s.players.filter((p) => p.id !== playerId);
  if (s.hostId === playerId) s.hostId = s.players[0]?.id ?? null;
}

function findMember(row: RoomRow, tokenHash: string | null) {
  if (!tokenHash) return null;
  return row.state.players.find((p) => p.tokenHash === tokenHash) ?? null;
}

let lastCleanup = 0;
async function cleanupStaleRooms() {
  if (Date.now() - lastCleanup < 60_000) return;
  lastCleanup = Date.now();
  await query(
    `UPDATE games SET status = 'abandoned', end_reason = 'room expired (inactive)', ended_at = now()
     WHERE status = 'playing' AND room_id IN (
       SELECT id FROM rooms WHERE updated_at < now() - make_interval(hours => $1))`,
    [STALE_ROOM_HOURS],
  );
  await query(`DELETE FROM rooms WHERE updated_at < now() - make_interval(hours => $1)`, [STALE_ROOM_HOURS]);
}

// ------------------------------------------------------------------ views

export interface RoomView {
  room: {
    id: string;
    name: string;
    locked: boolean;
    settings: GameSettings;
    status: string;
    hostId: string | null;
    version: number;
  };
  me: { id: string; name: string } | null;
  players: { id: string; name: string; online: boolean; isHost: boolean }[];
  game: PublicGameView | null;
  log: LogEntry[];
  lastResult: LastResult | null;
}

function buildView(row: RoomRow, me: RoomPlayer | null): RoomView {
  const s = row.state;
  const now = Date.now();
  const canSeeTable = !!me || !row.password_hash;
  return {
    room: {
      id: row.id,
      name: row.name,
      locked: !!row.password_hash,
      settings: row.settings,
      status: gameActive(s) ? "playing" : "waiting",
      hostId: s.hostId,
      version: row.version,
    },
    me: me ? { id: me.id, name: me.name } : null,
    players: s.players.map((p) => ({
      id: p.id,
      name: p.name,
      online: now - (row.presence?.[p.id] ?? 0) < OFFLINE_AFTER_MS,
      isHost: p.id === s.hostId,
    })),
    game: s.game && canSeeTable ? viewFor(s.game, me?.id ?? null) : null,
    log: canSeeTable ? s.log : [],
    lastResult: s.lastResult,
  };
}

// ------------------------------------------------------------------ lobby

export interface LobbyRoom {
  id: string;
  name: string;
  locked: boolean;
  settings: GameSettings;
  status: string;
  playerCount: number;
  players: string[];
}

export async function listRooms(): Promise<LobbyRoom[]> {
  await cleanupStaleRooms();
  const rows = await query<RoomRow>(
    `SELECT id, name, password_hash, settings, status, player_count, state FROM rooms
     WHERE player_count > 0 ORDER BY (status = 'waiting') DESC, updated_at DESC LIMIT 200`,
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    locked: !!r.password_hash,
    settings: r.settings,
    status: r.status,
    playerCount: r.player_count,
    players: r.state.players.map((p) => p.name),
  }));
}

export async function createRoom(input: {
  tokenHash: string;
  playerName: unknown;
  roomName: unknown;
  password: unknown;
  settings: Partial<GameSettings>;
}): Promise<{ roomId: string }> {
  const settings = normalizeSettings(input.settings);
  const playerName = cleanName(input.playerName);
  const roomName = cleanName(input.roomName, `${playerName}'s room`).slice(0, 40);
  const pw = typeof input.password === "string" && input.password.length > 0 ? input.password.slice(0, 100) : null;
  const player: RoomPlayer = { id: randomId(8), name: playerName, tokenHash: input.tokenHash, joinedAt: Date.now() };
  const state: RoomState = { players: [player], hostId: player.id, gameId: null, game: null, log: [], lastResult: null };
  const id = randomId(8);
  await query(
    `INSERT INTO rooms (id, name, password_hash, settings, state, presence, status, player_count)
     VALUES ($1, $2, $3, $4, $5, $6, 'waiting', 1)`,
    [id, roomName, pw ? hashPassword(pw) : null, JSON.stringify(settings), JSON.stringify(state), JSON.stringify({ [player.id]: Date.now() })],
  );
  return { roomId: id };
}

export async function joinRoom(id: string, tokenHash: string, rawName: unknown, password: unknown): Promise<RoomView> {
  return tx(async (c) => {
    const row = await lockRoom(c, id);
    const existing = findMember(row, tokenHash);
    if (existing) return buildView(row, existing);
    if (row.password_hash && !verifyPassword(String(password ?? ""), row.password_hash)) {
      throw new HttpError(403, "Wrong room password");
    }
    if (gameActive(row.state)) throw new HttpError(409, "A game is in progress — wait for it to finish");
    if (row.state.players.length >= row.settings.maxPlayers) throw new HttpError(409, "Room is full");
    const player: RoomPlayer = {
      id: randomId(8),
      name: uniqueName(cleanName(rawName), row.state.players),
      tokenHash,
      joinedAt: Date.now(),
    };
    row.state.players.push(player);
    if (!row.state.hostId) row.state.hostId = player.id;
    await saveRoom(c, row);
    await c.query(`UPDATE rooms SET presence = presence || $2::jsonb WHERE id = $1`, [id, JSON.stringify({ [player.id]: Date.now() })]);
    row.version += 1;
    return buildView(row, player);
  });
}

export interface LongPoll {
  since: number;
  maxMs: number;
  signal?: AbortSignal;
}

/**
 * Returns the room as seen by the caller. With `wait`, holds the request until the
 * room's version moves past `wait.since` (long polling) and answers from that same
 * query, so a change costs a single database round trip to deliver.
 */
export async function getRoomView(id: string, tokenHash: string | null, wait?: LongPoll): Promise<RoomView> {
  let row = wait ? await waitForRow(id, wait) : undefined;
  if (!row) row = (await query<RoomRow>("SELECT * FROM rooms WHERE id = $1", [id]))[0];
  if (!row) throw new HttpError(404, "Room not found");
  const me = findMember(row, tokenHash);
  if (me && Date.now() - (row.presence?.[me.id] ?? 0) > 8_000) {
    row.presence = { ...row.presence, [me.id]: Date.now() };
    // Presence lives outside the versioned state, and is written after the response is sent.
    const patch = JSON.stringify({ [me.id]: Date.now() });
    after(() => query(`UPDATE rooms SET presence = presence || $2::jsonb WHERE id = $1`, [id, patch]).catch(() => {}));
  }
  return buildView(row, me);
}

const LONG_POLL_INTERVAL_MS = 150;

/** Polls until the version changes; the big `state` column is only transferred when it has. */
async function waitForRow(id: string, { since, maxMs, signal }: LongPoll): Promise<RoomRow | undefined> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline && !signal?.aborted) {
    const rows = await query<RoomRow>(
      `SELECT id, name, password_hash, settings, presence, status, player_count, version, created_at, updated_at,
              CASE WHEN version <> $2 THEN state END AS state
       FROM rooms WHERE id = $1`,
      [id, since],
    );
    if (!rows[0]) return undefined; // deleted: the caller's fallback query reports 404
    if (rows[0].state) return rows[0];
    await new Promise((r) => setTimeout(r, LONG_POLL_INTERVAL_MS));
  }
  return undefined;
}

export type RoomAction = Action | { type: "start" } | { type: "leave" } | { type: "kick"; playerId: string };

const GAME_MOVES = new Set(["attack", "defend", "transfer", "take", "pass"]);

/**
 * Fast path for in-game moves: one read, then one atomic statement that saves the room
 * (only if nobody else changed it meanwhile), the move history and the game record.
 * Two database round trips per move instead of ~8 with an explicit transaction.
 */
async function gameMove(id: string, tokenHash: string | null, action: Action): Promise<RoomView> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = (await query<RoomRow>("SELECT * FROM rooms WHERE id = $1", [id]))[0];
    if (!row) throw new HttpError(404, "Room not found");
    const me = findMember(row, tokenHash);
    if (!me) throw new HttpError(403, "You are not in this room");
    const s = row.state;
    if (!s.game || !gameActive(s) || !s.gameId) throw new HttpError(409, "No game in progress");
    let result;
    try {
      result = applyAction(s.game, me.id, action);
    } catch (e) {
      if (e instanceof GameError) throw new HttpError(400, e.message);
      throw e;
    }
    const game = result.state;
    s.game = game;
    appendLog(s, result.events);
    const finished = game.phase === "finished";
    const loserName = finished && game.loser ? nameOf(s, game.loser) ?? null : null;
    if (finished) s.lastResult = { gameId: s.gameId, status: "finished", loserName, reason: null, endedAt: Date.now() };
    const events = result.events.map((e) => ({
      seq: e.seq,
      type: e.type,
      player_id: e.playerId ?? null,
      player_name: nameOf(s, e.playerId) ?? null,
      data: e,
    }));

    const saved = await query<{ version: number }>(
      `WITH upd AS (
         UPDATE rooms SET state = $3::jsonb, status = $4, version = version + 1, updated_at = now()
         WHERE id = $1 AND version = $2
         RETURNING version
       ), ev AS (
         INSERT INTO game_events (game_id, seq, type, player_id, player_name, data, hands, table_state, deck_count)
         SELECT $5, e.seq, e.type, e.player_id, e.player_name, e.data, $6::jsonb, $7::jsonb, $8
         FROM upd, jsonb_to_recordset($9::jsonb) AS e(seq int, type text, player_id text, player_name text, data jsonb)
       ), gm AS (
         UPDATE games SET
           move_count = $10,
           status     = CASE WHEN $11::boolean THEN 'finished' ELSE status END,
           loser_id   = CASE WHEN $11::boolean THEN $12 ELSE loser_id END,
           loser_name = CASE WHEN $11::boolean THEN $13 ELSE loser_name END,
           end_reason = CASE WHEN $11::boolean THEN $14 ELSE end_reason END,
           ended_at   = CASE WHEN $11::boolean THEN now() ELSE ended_at END
         FROM upd WHERE games.id = $5
       )
       SELECT version FROM upd`,
      [
        id,
        row.version,
        JSON.stringify(s),
        finished ? "waiting" : "playing",
        s.gameId,
        JSON.stringify(game.hands),
        JSON.stringify(game.table),
        game.deck.length,
        JSON.stringify(events),
        game.seq,
        finished,
        finished ? game.loser : null,
        loserName,
        finished ? (game.loser ? "durak decided" : "draw") : null,
      ],
    );
    if (saved[0]) {
      row.version = saved[0].version;
      return buildView(row, me);
    }
    // Someone else changed the room between our read and write: re-read and re-validate.
  }
  throw new HttpError(409, "The game is busy — try again");
}

export async function roomAction(id: string, tokenHash: string | null, action: RoomAction): Promise<RoomView | null> {
  if (GAME_MOVES.has(action.type)) return gameMove(id, tokenHash, action as Action);
  return tx(async (c) => {
    const row = await lockRoom(c, id);
    const me = findMember(row, tokenHash);
    if (!me) throw new HttpError(403, "You are not in this room");
    const s = row.state;

    switch (action.type) {
      case "start": {
        if (s.hostId !== me.id) throw new HttpError(403, "Only the host can start the game");
        if (gameActive(s)) throw new HttpError(409, "Game already running");
        if (s.players.length < 2) throw new HttpError(409, "Need at least 2 players");
        const ids = s.players.map((p) => p.id);
        const { state: game, events } = createGame(ids, row.settings, secureRng);
        const res = await c.query<{ id: string }>(
          `INSERT INTO games (room_id, room_name, settings, players, trump_card, initial_deck, initial_hands)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [
            row.id,
            row.name,
            JSON.stringify(game.settings),
            JSON.stringify(s.players.map((p) => ({ id: p.id, name: p.name }))),
            game.trumpCard,
            JSON.stringify(game.deck),
            JSON.stringify(game.hands),
          ],
        );
        s.gameId = Number(res.rows[0].id);
        s.game = game;
        s.log = [];
        s.lastResult = null;
        appendLog(s, events);
        await recordEvents(c, s.gameId, s, game, events);
        break;
      }
      case "leave": {
        if (gameActive(s)) await stopGame(c, row, "abandoned", `${me.name} left the game`);
        removePlayer(row, me.id);
        if (s.players.length === 0) {
          await c.query("DELETE FROM rooms WHERE id = $1", [row.id]);
          return null;
        }
        break;
      }
      case "kick": {
        if (s.hostId !== me.id) throw new HttpError(403, "Only the host can remove players");
        const target = s.players.find((p) => p.id === action.playerId);
        if (!target || target.id === me.id) throw new HttpError(400, "No such player");
        if (gameActive(s)) {
          const seen = row.presence?.[target.id] ?? 0;
          if (Date.now() - seen < OFFLINE_AFTER_MS) throw new HttpError(409, "You can only remove offline players during a game");
          await stopGame(c, row, "abandoned", `${target.name} was removed (offline)`);
        }
        removePlayer(row, target.id);
        break;
      }
      default:
        throw new HttpError(400, "Unknown action");
    }
    await saveRoom(c, row);
    row.version += 1;
    return buildView(row, me);
  });
}

// ------------------------------------------------------------------ admin

export async function adminListRooms() {
  await cleanupStaleRooms();
  const rows = await query<RoomRow>(`SELECT * FROM rooms ORDER BY updated_at DESC LIMIT 500`);
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    locked: !!r.password_hash,
    settings: r.settings,
    status: r.status,
    gameId: r.state.gameId,
    players: r.state.players.map((p) => ({ id: p.id, name: p.name, online: now - (r.presence?.[p.id] ?? 0) < OFFLINE_AFTER_MS })),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function adminRoom(id: string) {
  const rows = await query<RoomRow>("SELECT * FROM rooms WHERE id = $1", [id]);
  const r = rows[0];
  if (!r) throw new HttpError(404, "Room not found");
  const now = Date.now();
  return {
    id: r.id,
    name: r.name,
    locked: !!r.password_hash,
    settings: r.settings,
    status: r.status,
    version: r.version,
    hostId: r.state.hostId,
    gameId: r.state.gameId,
    players: r.state.players.map((p) => ({
      id: p.id,
      name: p.name,
      joinedAt: p.joinedAt,
      online: now - (r.presence?.[p.id] ?? 0) < OFFLINE_AFTER_MS,
    })),
    // Full, unfiltered game state: every hand, the deck order and the discard pile.
    game: r.state.game,
    log: r.state.log,
    lastResult: r.state.lastResult,
    updatedAt: r.updated_at,
  };
}

export async function adminRoomAction(id: string, action: { type: "cancel" } | { type: "kick"; playerId: string } | { type: "delete" }) {
  return tx(async (c) => {
    const row = await lockRoom(c, id);
    if (action.type === "delete") {
      await stopGame(c, row, "cancelled", "Room closed by admin");
      await c.query("DELETE FROM rooms WHERE id = $1", [id]);
      return { deleted: true };
    }
    if (action.type === "cancel") {
      if (!gameActive(row.state)) throw new HttpError(409, "No game in progress");
      await stopGame(c, row, "cancelled", "Game cancelled by admin");
    }
    if (action.type === "kick") {
      const target = row.state.players.find((p) => p.id === action.playerId);
      if (!target) throw new HttpError(404, "No such player");
      if (gameActive(row.state)) await stopGame(c, row, "cancelled", `${target.name} was removed by admin`);
      removePlayer(row, target.id);
      if (row.state.players.length === 0) {
        await c.query("DELETE FROM rooms WHERE id = $1", [id]);
        return { deleted: true };
      }
    }
    await saveRoom(c, row);
    return { ok: true };
  });
}

export async function adminListGames(opts: { limit: number; offset: number; status?: string; q?: string }) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.status) {
    params.push(opts.status);
    where.push(`status = $${params.length}`);
  }
  if (opts.q) {
    params.push(`%${opts.q}%`);
    where.push(`(room_name ILIKE $${params.length} OR players::text ILIKE $${params.length} OR room_id = $${params.length + 1})`);
    params.push(opts.q);
  }
  params.push(opts.limit, opts.offset);
  const rows = await query(
    `SELECT id, room_id, room_name, settings, players, trump_card, status, loser_name, end_reason, move_count, started_at, ended_at
     FROM games ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY started_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return rows;
}

export async function adminGame(id: number) {
  const games = await query(`SELECT * FROM games WHERE id = $1`, [id]);
  if (!games[0]) throw new HttpError(404, "Game not found");
  const events = await query(
    `SELECT seq, type, player_id, player_name, data, hands, table_state, deck_count, created_at
     FROM game_events WHERE game_id = $1 ORDER BY seq`,
    [id],
  );
  return { game: games[0], events };
}

export async function adminStats() {
  const [r] = await query<{ rooms: number; playing: number; games: number; finished: number; cancelled: number; abandoned: number }>(
    `SELECT
       (SELECT count(*)::int FROM rooms) AS rooms,
       (SELECT count(*)::int FROM rooms WHERE status = 'playing') AS playing,
       (SELECT count(*)::int FROM games) AS games,
       (SELECT count(*)::int FROM games WHERE status = 'finished') AS finished,
       (SELECT count(*)::int FROM games WHERE status = 'cancelled') AS cancelled,
       (SELECT count(*)::int FROM games WHERE status = 'abandoned') AS abandoned`,
  );
  return r;
}
