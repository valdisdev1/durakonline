"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, usePolling } from "@/lib/client";
import { AdminGate, adminLogout, fmtDuration, fmtTime } from "@/components/AdminGate";
import { settingsSummary } from "@/components/settings";
import { GameStatus } from "@/components/GameStatus";
import type { GameSettings } from "@/lib/durak";

interface AdminRoom {
  id: string;
  name: string;
  locked: boolean;
  settings: GameSettings;
  status: string;
  gameId: number | null;
  players: { id: string; name: string; online: boolean }[];
  createdAt: string;
  updatedAt: string;
}
interface Stats {
  rooms: number;
  playing: number;
  games: number;
  finished: number;
  cancelled: number;
  abandoned: number;
}
interface GameRow {
  id: string;
  room_id: string;
  room_name: string;
  settings: GameSettings;
  players: { id: string; name: string }[];
  trump_card: string;
  status: string;
  loser_name: string | null;
  end_reason: string | null;
  move_count: number;
  started_at: string;
  ended_at: string | null;
}

export default function AdminPage() {
  return (
    <AdminGate>
      <Dashboard />
    </AdminGate>
  );
}

function Dashboard() {
  const [tab, setTab] = useState<"rooms" | "games">("rooms");
  const [stats, setStats] = useState<Stats | null>(null);
  return (
    <main className="container">
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1>Admin panel</h1>
        <button className="btn small" onClick={adminLogout}>
          Log out
        </button>
      </div>
      {stats && (
        <div className="row" style={{ marginBottom: 16 }}>
          <span className="chip">{stats.rooms} rooms</span>
          <span className="chip gold">{stats.playing} games live</span>
          <span className="chip">{stats.games} games total</span>
          <span className="chip green">{stats.finished} finished</span>
          <span className="chip red">{stats.cancelled} cancelled</span>
          <span className="chip">{stats.abandoned} abandoned</span>
        </div>
      )}
      <SpeedCheck />
      <div className="tabs">
        <button className={`tab ${tab === "rooms" ? "active" : ""}`} onClick={() => setTab("rooms")}>
          Live rooms
        </button>
        <button className={`tab ${tab === "games" ? "active" : ""}`} onClick={() => setTab("games")}>
          Game history
        </button>
      </div>
      {tab === "rooms" ? <RoomsTab onStats={setStats} /> : <GamesTab />}
    </main>
  );
}

interface Diagnostics {
  functionRegion: string;
  databaseRegion: string | null;
  databaseHost: string;
  firstQueryMs: number;
  roundTripMs: number;
  suggestedFunctionRegion: string | null;
  mismatch: boolean;
  estimatedMoveDelayMs: number;
}

/** Shows where the server and database run and how long a database round trip takes. */
function SpeedCheck() {
  const [d, setD] = useState<Diagnostics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      setD(await api<Diagnostics>("/api/admin/diagnostics"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    run();
  }, []);
  const slow = !!d && d.roundTripMs > 20;
  return (
    <section className="panel stack" style={{ marginBottom: 16, gap: 8 }}>
      <div className="spread">
        <h3 style={{ margin: 0 }}>Speed check</h3>
        <button className="btn small" disabled={busy} onClick={run}>
          {busy ? "Measuring…" : "Measure again"}
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {d && (
        <>
          <div className="row small">
            <span className="chip">server region: {d.functionRegion}</span>
            <span className="chip">database: {d.databaseRegion ?? d.databaseHost}</span>
            <span className={`chip ${slow ? "red" : "green"}`}>database round trip: {d.roundTripMs} ms</span>
            <span className={`chip ${d.estimatedMoveDelayMs > 300 ? "red" : "green"}`}>≈ {d.estimatedMoveDelayMs} ms until a move shows on other screens</span>
          </div>
          {d.mismatch && (
            <div className="error">
              The server runs in <b>{d.functionRegion}</b> but the database is in <b>{d.databaseRegion}</b>, so every query travels between them.
              In Vercel, open Settings → Functions → Function Region, choose <b>{d.suggestedFunctionRegion}</b>, then redeploy.
            </div>
          )}
          {!d.mismatch && slow && (
            <div className="notice small">
              Database round trips are slow. Make sure the Vercel function region is the one closest to the database region, then redeploy.
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RoomsTab({ onStats }: { onStats: (s: Stats) => void }) {
  const [rooms, setRooms] = useState<AdminRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await api<{ rooms: AdminRoom[]; stats: Stats }>("/api/admin/rooms");
      setRooms(r.rooms);
      onStats(r.stats);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  usePolling(load, () => 4000, []);

  async function act(id: string, type: "cancel" | "delete", label: string) {
    if (!confirm(`${label}?`)) return;
    try {
      await api(`/api/admin/rooms/${id}`, { body: { type } });
      load();
    } catch (e) {
      alert((e as Error).message);
    }
  }

  if (error) return <div className="error">{error}</div>;
  if (!rooms) return <p className="muted">Loading…</p>;
  if (!rooms.length) return <p className="muted">No rooms right now.</p>;
  return (
    <table className="list">
      <thead>
        <tr>
          <th>Room</th>
          <th>Status</th>
          <th>Players</th>
          <th>Rules</th>
          <th>Last activity</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {rooms.map((r) => (
          <tr key={r.id}>
            <td>
              <Link href={`/admin/rooms/${r.id}`}>
                {r.locked && "🔒 "}
                <b>{r.name}</b>
              </Link>
              <div className="mono muted">{r.id}</div>
            </td>
            <td>{r.status === "playing" ? <span className="chip gold">playing</span> : <span className="chip green">waiting</span>}</td>
            <td>
              {r.players.map((p) => (
                <div key={p.id} className="row small" style={{ gap: 6 }}>
                  <span className={`dot ${p.online ? "on" : ""}`} />
                  {p.name}
                </div>
              ))}
            </td>
            <td className="small muted">{settingsSummary(r.settings).join(" · ")}</td>
            <td className="small">{fmtTime(r.updatedAt)}</td>
            <td>
              <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                <Link className="btn small" href={`/admin/rooms/${r.id}`}>
                  View
                </Link>
                {r.status === "playing" && (
                  <button className="btn small danger" onClick={() => act(r.id, "cancel", `Cancel the game in "${r.name}"`)}>
                    Cancel game
                  </button>
                )}
                <button className="btn small danger" onClick={() => act(r.id, "delete", `Delete room "${r.name}"`)}>
                  Delete
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GamesTab() {
  const [games, setGames] = useState<GameRow[] | null>(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const limit = 50;

  usePolling(
    async () => {
      try {
        const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
        if (status) params.set("status", status);
        if (q.trim()) params.set("q", q.trim());
        const r = await api<{ games: GameRow[] }>(`/api/admin/games?${params}`);
        setGames(r.games);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    () => 10000,
    [status, q, offset],
  );

  return (
    <div className="stack">
      <div className="row">
        <input placeholder="Search room, player or room id…" value={q} onChange={(e) => (setQ(e.target.value), setOffset(0))} />
        <select value={status} onChange={(e) => (setStatus(e.target.value), setOffset(0))}>
          <option value="">All statuses</option>
          <option value="playing">Playing</option>
          <option value="finished">Finished</option>
          <option value="cancelled">Stopped by admin</option>
          <option value="abandoned">Abandoned (left / inactive)</option>
        </select>
      </div>
      {error && <div className="error">{error}</div>}
      {!games ? (
        <p className="muted">Loading…</p>
      ) : games.length === 0 ? (
        <p className="muted">No games found.</p>
      ) : (
        <table className="list">
          <thead>
            <tr>
              <th>#</th>
              <th>Room</th>
              <th>Players</th>
              <th>Status</th>
              <th>Durak</th>
              <th>Moves</th>
              <th>Started</th>
              <th>Duration</th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.id}>
                <td>
                  <Link href={`/admin/games/${g.id}`}>#{g.id}</Link>
                </td>
                <td>
                  {g.room_name}
                  <div className="small muted">{settingsSummary(g.settings).slice(0, 2).join(" · ")}</div>
                </td>
                <td className="small">{g.players.map((p) => p.name).join(", ")}</td>
                <td>
                  <GameStatus status={g.status} reason={g.end_reason} />
                  {g.end_reason && g.status !== "finished" && <div className="small muted">{g.end_reason}</div>}
                </td>
                <td>{g.loser_name ?? (g.status === "finished" ? "draw" : "—")}</td>
                <td>{g.move_count}</td>
                <td className="small">{fmtTime(g.started_at)}</td>
                <td className="small">{fmtDuration(g.started_at, g.ended_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row">
        <button className="btn small" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
          ← Newer
        </button>
        <button className="btn small" disabled={!games || games.length < limit} onClick={() => setOffset(offset + limit)}>
          Older →
        </button>
      </div>
    </div>
  );
}
