"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/client";
import { AdminGate, fmtDuration, fmtTime } from "@/components/AdminGate";
import { Card, CardText } from "@/components/Card";
import { describeEvent } from "@/components/describe";
import { settingsSummary } from "@/components/settings";
import { GameStatus } from "@/components/GameStatus";
import { sortHand, suitOf, type GameEvent, type GameSettings, type TablePair } from "@/lib/durak";

interface GameRecord {
  id: string;
  room_id: string;
  room_name: string;
  settings: GameSettings;
  players: { id: string; name: string }[];
  trump_card: string;
  initial_deck: string[];
  initial_hands: Record<string, string[]>;
  status: string;
  loser_name: string | null;
  end_reason: string | null;
  move_count: number;
  started_at: string;
  ended_at: string | null;
}
interface EventRow {
  seq: number;
  type: string;
  player_id: string | null;
  player_name: string | null;
  data: GameEvent;
  hands: Record<string, string[]> | null;
  table_state: TablePair[] | null;
  deck_count: number | null;
  created_at: string;
}

export default function AdminGamePage() {
  return (
    <AdminGate>
      <GameHistory />
    </AdminGate>
  );
}

function GameHistory() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{ game: GameRecord; events: EventRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    api<{ game: GameRecord; events: EventRow[] }>(`/api/admin/games/${id}`)
      .then((d) => {
        setData(d);
        setStep(d.events.length - 1);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!data) return;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") setStep((s) => Math.min(data.events.length - 1, s + 1));
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [data]);

  if (error)
    return (
      <main className="container stack">
        <div className="error">{error}</div>
        <Link href="/admin">← Back to admin</Link>
      </main>
    );
  if (!data) return <main className="container muted">Loading…</main>;

  const { game, events } = data;
  const names = Object.fromEntries(game.players.map((p) => [p.id, p.name]));
  const trump = suitOf(game.trump_card);
  const ev = events[step];

  function download() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `durak-game-${game.id}.json`;
    a.click();
  }

  return (
    <main className="container stack">
      <Link href="/admin">← Back to admin</Link>
      <div className="spread">
        <div>
          <h1 style={{ marginBottom: 4 }}>
            Game #{game.id} — {game.room_name}
          </h1>
          <div className="small muted">
            {settingsSummary(game.settings).join(" · ")} · trump <CardText code={game.trump_card} />
          </div>
        </div>
        <button className="btn small" onClick={download}>
          ⬇ Download JSON
        </button>
      </div>
      <div className="row">
        <GameStatus status={game.status} reason={game.end_reason} />
        {game.loser_name && <span className="chip red">durak: {game.loser_name}</span>}
        {game.end_reason && <span className="chip">{game.end_reason}</span>}
        <span className="chip">{game.move_count} events</span>
        <span className="chip">started {fmtTime(game.started_at)}</span>
        <span className="chip">duration {fmtDuration(game.started_at, game.ended_at)}</span>
        <span className="chip">players: {game.players.map((p) => p.name).join(", ")}</span>
        {game.status === "playing" && (
          <Link className="chip gold" href={`/admin/rooms/${game.room_id}`}>
            live room →
          </Link>
        )}
      </div>

      <section className="panel">
        <h3>Initial deal</h3>
        <div className="hands-grid">
          {game.players.map((p) => (
            <div key={p.id} className="hand-box">
              <b>{p.name}</b>
              <div className="cards">
                {sortHand(game.initial_hands[p.id] ?? [], trump).map((c) => (
                  <Card key={c} code={c} size="sm" />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="small muted" style={{ marginTop: 10 }}>
          Stock after deal ({game.initial_deck.length}, top first):{" "}
          {game.initial_deck.map((c, i) => (
            <CardText key={i} code={c} />
          ))}
        </div>
      </section>

      <div className="grid grid-2" style={{ gridTemplateColumns: "380px 1fr" }}>
        <section className="panel">
          <h3>Moves ({events.length})</h3>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Click a move or use the arrow keys to step through.
          </div>
          <div className="event-list">
            {events.map((e, i) => (
              <button key={e.seq} className={i === step ? "on" : ""} onClick={() => setStep(i)}>
                <span className="mono muted">{e.seq}. </span>
                {describeEvent(e.data, names, true)}
              </button>
            ))}
            {(game.status === "cancelled" || game.status === "abandoned") && (
              <div className="error small" style={{ marginTop: 6 }}>
                ⛔ Game stopped mid-game: {game.end_reason ?? game.status}
                <div className="muted">{fmtTime(game.ended_at)}</div>
              </div>
            )}
          </div>
        </section>

        <section className="panel stack">
          {ev ? (
            <>
              <div className="spread">
                <h3 style={{ margin: 0 }}>After move {ev.seq}</h3>
                <div className="row">
                  <button className="btn small" disabled={step === 0} onClick={() => setStep(step - 1)}>
                    ← Prev
                  </button>
                  <button className="btn small" disabled={step === events.length - 1} onClick={() => setStep(step + 1)}>
                    Next →
                  </button>
                </div>
              </div>
              <div className="notice">
                {describeEvent(ev.data, names, true)}
                <div className="small muted">
                  {fmtTime(ev.created_at)} · deck {ev.deck_count ?? "?"} cards
                </div>
              </div>
              <div>
                <div className="small muted">Table</div>
                <div className="row" style={{ marginTop: 6, minHeight: 60 }}>
                  {(ev.table_state ?? []).length === 0 && <span className="muted small">empty</span>}
                  {(ev.table_state ?? []).map((t, i) => (
                    <div key={i} className="pair">
                      <Card code={t.a} />
                      {t.d && <Card code={t.d} />}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="small muted">Hands</div>
                <div className="hands-grid" style={{ marginTop: 6 }}>
                  {game.players.map((p) => {
                    const hand = ev.hands?.[p.id] ?? [];
                    return (
                      <div key={p.id} className="hand-box" style={ev.player_id === p.id ? { borderColor: "var(--accent)" } : undefined}>
                        <div className="spread">
                          <b>{p.name}</b>
                          <span className="small muted">{hand.length} cards</span>
                        </div>
                        <div className="cards">
                          {sortHand(hand, trump).map((c) => (
                            <Card key={c} code={c} size="sm" />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <p className="muted">No moves recorded.</p>
          )}
        </section>
      </div>
    </main>
  );
}
