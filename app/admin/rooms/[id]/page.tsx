"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api, usePolling } from "@/lib/client";
import { AdminGate, fmtTime } from "@/components/AdminGate";
import { Card, CardText, SuitText } from "@/components/Card";
import { describeEvent } from "@/components/describe";
import { settingsSummary } from "@/components/settings";
import { sortHand, type GameSettings, type GameState } from "@/lib/durak";
import type { LastResult, LogEntry } from "@/lib/rooms";

interface AdminRoomDetail {
  id: string;
  name: string;
  locked: boolean;
  settings: GameSettings;
  status: string;
  hostId: string | null;
  gameId: number | null;
  players: { id: string; name: string; joinedAt: number; online: boolean }[];
  game: GameState | null;
  log: LogEntry[];
  lastResult: LastResult | null;
  updatedAt: string;
}

export default function AdminRoomPage() {
  return (
    <AdminGate>
      <RoomDetail />
    </AdminGate>
  );
}

function RoomDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [room, setRoom] = useState<AdminRoomDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setRoom(await api<AdminRoomDetail>(`/api/admin/rooms/${id}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  usePolling(load, () => 1500, [id]);

  async function act(body: Record<string, unknown>, question: string) {
    if (!confirm(question)) return;
    try {
      const r = await api<{ deleted?: boolean }>(`/api/admin/rooms/${id}`, { body });
      if (r.deleted) return router.push("/admin");
      load();
    } catch (e) {
      alert((e as Error).message);
    }
  }

  if (error && !room)
    return (
      <main className="container stack">
        <div className="error">{error}</div>
        <Link href="/admin">← Back to admin</Link>
      </main>
    );
  if (!room) return <main className="container muted">Loading…</main>;

  const g = room.game;
  const names = Object.fromEntries(room.players.map((p) => [p.id, p.name]));
  const playing = room.status === "playing";

  return (
    <main className="container stack">
      <Link href="/admin">← Back to admin</Link>
      <div className="spread">
        <div>
          <h1 style={{ marginBottom: 4 }}>
            {room.locked && "🔒 "}
            {room.name} <span className="mono muted">{room.id}</span>
          </h1>
          <div className="small muted">{settingsSummary(room.settings).join(" · ")} · last activity {fmtTime(room.updatedAt)}</div>
        </div>
        <div className="row">
          <Link className="btn small" href={`/room/${room.id}`} target="_blank">
            Open as spectator
          </Link>
          {room.gameId && (
            <Link className="btn small" href={`/admin/games/${room.gameId}`}>
              Hand history #{room.gameId}
            </Link>
          )}
          {playing && (
            <button className="btn small danger" onClick={() => act({ type: "cancel" }, "Cancel the current game?")}>
              Cancel game
            </button>
          )}
          <button className="btn small danger" onClick={() => act({ type: "delete" }, "Delete this room? Players will be sent back to the lobby.")}>
            Delete room
          </button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}

      <section className="panel">
        <h3>Players</h3>
        <table className="list">
          <tbody>
            {room.players.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`dot ${p.online ? "on" : ""}`} />
                    <b>{p.name}</b>
                    {p.id === room.hostId && <span className="chip gold">host</span>}
                    {g && p.id === g.attacker && g.phase !== "finished" && <span className="chip gold">⚔ attacker</span>}
                    {g && p.id === g.defender && g.phase !== "finished" && <span className="chip red">🛡 defender</span>}
                  </span>
                </td>
                <td className="mono muted">{p.id}</td>
                <td className="small muted">joined {fmtTime(p.joinedAt)}</td>
                <td style={{ textAlign: "right" }}>
                  <button
                    className="btn small danger"
                    onClick={() => act({ type: "kick", playerId: p.id }, `Remove ${p.name}${playing ? " (this cancels the current game)" : ""}?`)}
                  >
                    Kick
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {room.lastResult && !playing && (
        <div className="notice">
          Last game #{room.lastResult.gameId}: <b>{room.lastResult.status}</b>
          {room.lastResult.loserName && <> — durak: {room.lastResult.loserName}</>}
          {room.lastResult.reason && <> — {room.lastResult.reason}</>}
        </div>
      )}

      {g ? (
        <>
          <section className="panel stack">
            <div className="spread">
              <h3 style={{ margin: 0 }}>Live game #{room.gameId}</h3>
              <div className="row small">
                <span>
                  Trump <CardText code={g.trumpCard} /> (<SuitText suit={g.trumpSuit} />)
                </span>
                <span>Bout {g.boutNo}</span>
                <span>Phase: {g.phase}</span>
                <span>Deck {g.deck.length}</span>
                <span>Discard {g.discard.length}</span>
              </div>
            </div>
            <div>
              <div className="small muted">Table</div>
              <div className="row" style={{ marginTop: 6 }}>
                {g.table.length === 0 && <span className="muted small">empty</span>}
                {g.table.map((t, i) => (
                  <div key={i} className="pair">
                    <Card code={t.a} />
                    {t.d && <Card code={t.d} />}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="small muted">All hands</div>
              <div className="hands-grid" style={{ marginTop: 6 }}>
                {g.order.map((p) => (
                  <div key={p} className="hand-box">
                    <div className="spread">
                      <b>{names[p] ?? p}</b>
                      <span className="small muted">{g.hands[p].length} cards</span>
                    </div>
                    <div className="cards">
                      {sortHand(g.hands[p], g.trumpSuit).map((c) => (
                        <Card key={c} code={c} size="sm" />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="small muted">Deck (next to draw first)</div>
              <div className="row" style={{ gap: 4, marginTop: 6 }}>
                {g.deck.map((c) => (
                  <Card key={c} code={c} size="sm" />
                ))}
              </div>
            </div>
          </section>
          <section className="panel">
            <h3>Recent moves</h3>
            <div className="log">
              {room.log.map((e) => (
                <div key={e.seq}>
                  <span className="muted mono">{new Date(e.ts).toLocaleTimeString()} </span>
                  {describeEvent(e, names, true)}
                </div>
              ))}
            </div>
          </section>
        </>
      ) : (
        <p className="muted">No game in progress.</p>
      )}
    </main>
  );
}
