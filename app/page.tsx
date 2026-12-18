"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, getSavedName, saveName, usePolling } from "@/lib/client";
import { CARD_BACKS, DEFAULT_SETTINGS, maxPlayersForDeck, type GameSettings } from "@/lib/durak";
import type { LobbyRoom } from "@/lib/rooms";
import { settingsSummary } from "@/components/settings";
import { CardBack } from "@/components/Card";

export default function Lobby() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [rooms, setRooms] = useState<LobbyRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [password, setPassword] = useState("");
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [filter, setFilter] = useState("");

  useEffect(() => setName(getSavedName()), []);

  usePolling(
    async () => {
      try {
        const r = await api<{ rooms: LobbyRoom[] }>("/api/rooms");
        setRooms(r.rooms);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    () => 5000,
    [],
  );

  const maxForDeck = maxPlayersForDeck(settings.deckSize);
  const update = (patch: Partial<GameSettings>) =>
    setSettings((s) => {
      const next = { ...s, ...patch };
      next.maxPlayers = Math.min(next.maxPlayers, maxPlayersForDeck(next.deckSize));
      return next;
    });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Enter your name first");
    setCreating(true);
    setError(null);
    try {
      saveName(name.trim());
      const r = await api<{ roomId: string }>("/api/rooms", {
        body: { playerName: name.trim(), roomName, password, settings },
      });
      router.push(`/room/${r.roomId}`);
    } catch (e) {
      setError((e as Error).message);
      setCreating(false);
    }
  }

  function join(id: string) {
    if (name.trim()) saveName(name.trim());
    router.push(`/room/${id}`);
  }

  const shown = (rooms ?? []).filter(
    (r) => !filter || r.name.toLowerCase().includes(filter.toLowerCase()) || r.players.some((p) => p.toLowerCase().includes(filter.toLowerCase())),
  );

  return (
    <main className="container grid grid-2">
      <section className="panel">
        <div className="spread" style={{ marginBottom: 12 }}>
          <h1>Rooms</h1>
          <input placeholder="Search rooms or players…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 240 }} />
        </div>
        {error && <p className="error">{error}</p>}
        {rooms === null ? (
          <p className="muted">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="muted">No open rooms yet — create one on the right.</p>
        ) : (
          <table className="list">
            <thead>
              <tr>
                <th>Room</th>
                <th>Players</th>
                <th className="hide-sm">Rules</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const full = r.playerCount >= r.settings.maxPlayers;
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        {r.locked && <span title="Password protected">🔒</span>}
                        <b>{r.name}</b>
                      </div>
                      <div className="small muted">{r.players.join(", ")}</div>
                    </td>
                    <td>
                      {r.playerCount}/{r.settings.maxPlayers}{" "}
                      {r.status === "playing" ? <span className="chip gold">playing</span> : <span className="chip green">waiting</span>}
                    </td>
                    <td className="hide-sm">
                      <div className="row" style={{ gap: 4 }}>
                        {settingsSummary(r.settings).map((s) => (
                          <span key={s} className="chip">
                            {s}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button className="btn small primary" onClick={() => join(r.id)} disabled={full && r.status !== "playing"}>
                        {r.status === "playing" ? "Watch" : full ? "Full" : "Join"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <aside className="stack">
        <section className="panel stack">
          <label>
            Your name
            <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && saveName(name.trim())} placeholder="e.g. Ivan" />
          </label>
        </section>

        <form className="panel stack" onSubmit={create}>
          <h2>Create a room</h2>
          <label>
            Room name
            <input value={roomName} maxLength={40} onChange={(e) => setRoomName(e.target.value)} placeholder={name ? `${name}'s room` : "My room"} />
          </label>
          <label>
            Password (optional — makes the room private)
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <div className="form-grid">
            <label>
              Game type
              <select value={settings.variant} onChange={(e) => update({ variant: e.target.value as GameSettings["variant"] })}>
                <option value="podkidnoy" title="Podkidnoy">Throw-in</option>
                <option value="perevodnoy" title="Perevodnoy">Transfer</option>
              </select>
            </label>
            <label>
              Deck
              <select value={settings.deckSize} onChange={(e) => update({ deckSize: Number(e.target.value) as GameSettings["deckSize"] })}>
                <option value={24}>24 cards (9–A)</option>
                <option value={36}>36 cards (6–A)</option>
                <option value={52}>52 cards (2–A)</option>
              </select>
            </label>
            <label>
              Max players
              <select value={settings.maxPlayers} onChange={(e) => update({ maxPlayers: Number(e.target.value) })}>
                {Array.from({ length: maxForDeck - 1 }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Who can throw in
              <select value={settings.throwIn} onChange={(e) => update({ throwIn: e.target.value as GameSettings["throwIn"] })}>
                <option value="all">Everyone</option>
                <option value="neighbors">Neighbours only</option>
              </select>
            </label>
            <label>
              First bout limit
              <select value={settings.firstBoutLimit} onChange={(e) => update({ firstBoutLimit: Number(e.target.value) as 5 | 6 })}>
                <option value={5}>5 cards</option>
                <option value={6}>6 cards</option>
              </select>
            </label>
          </div>
          <fieldset className="back-picker">
            <legend>Card back</legend>
            {CARD_BACKS.map((c) => (
              <button key={c} type="button" aria-label={`${c} card back`} aria-pressed={settings.cardBack === c} title={c} onClick={() => update({ cardBack: c })}>
                <CardBack size="sm" color={c} />
              </button>
            ))}
          </fieldset>
          <button className="btn primary big" disabled={creating}>
            {creating ? "Creating…" : "Create room"}
          </button>
        </form>
      </aside>
    </main>
  );
}
