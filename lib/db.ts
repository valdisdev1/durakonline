import { Pool, type PoolClient } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __durakPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __durakSchema: Promise<void> | undefined;
}

function connectionString() {
  const url =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("DATABASE_URL is not set. See .env.example");
  return url;
}

export function pool(): Pool {
  if (!globalThis.__durakPool) {
    const url = connectionString();
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    globalThis.__durakPool = new Pool({
      connectionString: url,
      // Serverless: keep the pool tiny, the provider's pooler does the rest.
      max: 3,
      idleTimeoutMillis: 10_000,
      ssl: local ? undefined : { rejectUnauthorized: false },
    });
  }
  return globalThis.__durakPool;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  password_hash TEXT,
  settings      JSONB NOT NULL,
  state         JSONB NOT NULL,
  presence      JSONB NOT NULL DEFAULT '{}'::jsonb,
  status        TEXT NOT NULL DEFAULT 'waiting',
  player_count  INT NOT NULL DEFAULT 0,
  version       INT NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS games (
  id            BIGSERIAL PRIMARY KEY,
  room_id       TEXT NOT NULL,
  room_name     TEXT NOT NULL,
  settings      JSONB NOT NULL,
  players       JSONB NOT NULL,
  trump_card    TEXT NOT NULL,
  initial_deck  JSONB NOT NULL,
  initial_hands JSONB NOT NULL,
  status        TEXT NOT NULL DEFAULT 'playing',
  loser_id      TEXT,
  loser_name    TEXT,
  end_reason    TEXT,
  move_count    INT NOT NULL DEFAULT 0,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS games_started_idx ON games (started_at DESC);
CREATE INDEX IF NOT EXISTS games_room_idx ON games (room_id);

CREATE TABLE IF NOT EXISTS game_events (
  id          BIGSERIAL PRIMARY KEY,
  game_id     BIGINT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seq         INT NOT NULL,
  type        TEXT NOT NULL,
  player_id   TEXT,
  player_name TEXT,
  data        JSONB NOT NULL,
  hands       JSONB,
  table_state JSONB,
  deck_count  INT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS game_events_game_idx ON game_events (game_id, seq);
`;

export function ensureSchema(): Promise<void> {
  if (!globalThis.__durakSchema) {
    globalThis.__durakSchema = (async () => {
      const client = await pool().connect();
      try {
        await client.query("BEGIN");
        // Serialise concurrent cold starts creating the schema.
        await client.query("SELECT pg_advisory_xact_lock(424242)");
        await client.query(SCHEMA);
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        globalThis.__durakSchema = undefined;
        throw e;
      } finally {
        client.release();
      }
    })();
  }
  return globalThis.__durakSchema;
}

export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const res = await pool().query(text, params);
  return res.rows as T[];
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
