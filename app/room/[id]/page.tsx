"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError, getSavedName, saveName, usePolling } from "@/lib/client";
import type { RoomView } from "@/lib/rooms";
import type { Card as CardCode } from "@/lib/durak";
import { Card, CardBack, CardText, SuitText, TrumpCard } from "@/components/Card";
import { ThrownCard } from "@/components/ThrownCard";
import { describeEvent } from "@/components/describe";
import { settingsSummary } from "@/components/settings";

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [view, setView] = useState<RoomView | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<CardCode | null>(null);
  const versionRef = useRef(0);
  const pendingRef = useRef(0); // actions in flight; their optimistic view must not be overwritten

  const accept = (v: RoomView) => {
    const cur = versionRef.current;
    if (v.room.version < cur) return; // stale poll response
    if (v.room.version === cur && pendingRef.current > 0) return; // would undo an optimistic move
    versionRef.current = v.room.version;
    setView(v);
  };

  usePolling(
    async () => {
      // Long poll: the server holds the request until the room changes (or ~15 s pass).
      // A hidden tab does a plain fetch instead, every few seconds.
      const since = versionRef.current && !document.hidden ? `?since=${versionRef.current}` : "";
      try {
        accept(await api<RoomView>(`/api/rooms/${id}${since}`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return setNotFound(true);
        throw e;
      }
    },
    (failed) => (failed ? 2000 : 30),
    [id],
  );

  // Drop a selection that is no longer valid after the state changes.
  useEffect(() => {
    if (selected && view?.game && !view.game.myHand.includes(selected)) setSelected(null);
  }, [view, selected]);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    pendingRef.current += 1;
    // Show the move straight away; the server's answer replaces this a moment later.
    setView((v) => (v ? optimistic(v, body) : v));
    setSelected(null);
    try {
      const r = await api<RoomView | { left: true }>(`/api/rooms/${id}/action`, { body });
      pendingRef.current -= 1;
      if ("left" in r) return router.push("/");
      accept(r);
    } catch (e) {
      pendingRef.current -= 1;
      setError((e as Error).message);
      // Undo the optimistic move by reloading the real state.
      api<RoomView>(`/api/rooms/${id}`)
        .then((v) => {
          versionRef.current = v.room.version;
          setView(v);
        })
        .catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  if (notFound)
    return (
      <main className="container">
        <div className="panel stack">
          <h1>Room not found</h1>
          <p className="muted">It may have been closed or expired.</p>
          <Link href="/" className="btn primary" style={{ alignSelf: "flex-start" }}>
            Back to lobby
          </Link>
        </div>
      </main>
    );
  if (!view)
    return (
      <main className="container">
        <p className="muted">Loading room…</p>
      </main>
    );

  return (
    <main className="container stack">
      <div className="spread">
        <div>
          <h1 style={{ marginBottom: 4 }}>
            {view.room.locked && "🔒 "}
            {view.room.name}
          </h1>
          <div className="row" style={{ gap: 4 }}>
            {settingsSummary(view.room.settings).map((s) => (
              <span key={s} className="chip">
                {s}
              </span>
            ))}
          </div>
        </div>
        <div className="row">
          <button
            className="btn small"
            onClick={() => navigator.clipboard?.writeText(window.location.href)}
            title="Copy invite link"
          >
            🔗 Copy link
          </button>
          {view.me && (
            <button
              className="btn small danger"
              disabled={busy}
              onClick={() => {
                if (view.room.status !== "playing" || confirm("Leaving now ends the game for everyone. Leave?")) act({ type: "leave" });
              }}
            >
              Leave
            </button>
          )}
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      {!view.me && <JoinPanel view={view} roomId={id} onJoined={accept} />}

      <div className="grid grid-2">
        <GameTable view={view} busy={busy} act={act} selected={selected} setSelected={setSelected} />
        <aside className="stack">
          <PlayersPanel view={view} busy={busy} act={act} />
          <LogPanel view={view} />
        </aside>
      </div>
    </main>
  );
}

/** Predicts the visible result of our own move so it appears without waiting for the server. */
function optimistic(v: RoomView, body: Record<string, unknown>): RoomView {
  const g = v.game;
  if (!g || g.phase === "finished") return v;
  const card = body.card as CardCode | undefined;
  const noMoves = { attack: [], defend: {}, transfer: [], take: false, pass: false };
  const me = v.me?.id;
  const withoutCard = () => g.myHand.filter((c) => c !== card);
  const handCounts = me && card ? { ...g.handCounts, [me]: g.handCounts[me] - 1 } : g.handCounts;
  switch (body.type) {
    case "attack":
    case "transfer":
      if (!card) return v;
      return { ...v, game: { ...g, myHand: withoutCard(), handCounts, table: [...g.table, { a: card, d: null }], moves: noMoves } };
    case "defend": {
      const t = body.target as number;
      if (!card || !g.table[t]) return v;
      const table = g.table.map((p, i) => (i === t ? { ...p, d: card } : p));
      return { ...v, game: { ...g, myHand: withoutCard(), handCounts, table, moves: noMoves } };
    }
    case "take":
      return { ...v, game: { ...g, phase: "taking", moves: noMoves } };
    case "pass":
      return { ...v, game: { ...g, passed: me ? [...g.passed, me] : g.passed, moves: noMoves } };
    default:
      return v;
  }
}

// ------------------------------------------------------------------ join

function JoinPanel({ view, roomId, onJoined }: { view: RoomView; roomId: string; onJoined: (v: RoomView) => void }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(getSavedName()), []);

  const full = view.players.length >= view.room.settings.maxPlayers;
  const playing = view.room.status === "playing";

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Enter your name");
    setBusy(true);
    setError(null);
    try {
      saveName(name.trim());
      onJoined(await api<RoomView>(`/api/rooms/${roomId}/join`, { body: { name: name.trim(), password } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (playing || full)
    return (
      <div className="notice">
        {playing ? "A game is in progress — you are watching. You can join when it finishes." : "This room is full."}
      </div>
    );

  return (
    <form className="panel row" onSubmit={join} style={{ alignItems: "flex-end" }}>
      <label>
        Your name
        <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
      </label>
      {view.room.locked && (
        <label>
          Room password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </label>
      )}
      <button className="btn primary" disabled={busy}>
        Join room
      </button>
      {error && <span className="error">{error}</span>}
    </form>
  );
}

// ------------------------------------------------------------------ table

function GameTable({
  view,
  busy,
  act,
  selected,
  setSelected,
}: {
  view: RoomView;
  busy: boolean;
  act: (b: Record<string, unknown>) => void;
  selected: CardCode | null;
  setSelected: (c: CardCode | null) => void;
}) {
  const g = view.game;
  const me = view.me?.id;
  const names = useMemo(() => Object.fromEntries(view.players.map((p) => [p.id, p.name])), [view.players]);
  const isHost = !!me && view.room.hostId === me;
  const back = view.room.settings.cardBack ?? "red";

  // Where our last clicked hand card was, so it can fly from there to the table.
  const handClick = useRef<DOMRect | null>(null);
  const ready = useRef(false);
  useEffect(() => {
    ready.current = true;
  }, []);
  // Who played each card. Our own move isn't in the log until the server confirms it.
  const playedBy = useMemo(() => {
    const by: Record<CardCode, string> = {};
    for (const e of view.log) if (e.card && e.playerId && e.type !== "start") by[e.card] = e.playerId;
    return by;
  }, [view.log]);

  if (!g) {
    return (
      <section className="felt" style={{ justifyContent: "center", alignItems: "center" }}>
        {view.lastResult && <ResultBanner view={view} />}
        <div className="banner stack" style={{ alignItems: "center" }}>
          <div className="big">Waiting for players</div>
          <div>
            {view.players.length}/{view.room.settings.maxPlayers} joined
          </div>
          {isHost ? (
            <button className="btn primary big" disabled={busy || view.players.length < 2} onClick={() => act({ type: "start" })}>
              {view.players.length < 2 ? "Need at least 2 players" : "Start game"}
            </button>
          ) : (
            <div className="muted">The host starts the game.</div>
          )}
        </div>
      </section>
    );
  }

  const finished = g.phase === "finished";
  const inGame = !!me && g.order.includes(me);
  // Seat opponents clockwise starting after me.
  const myIdx = inGame ? g.order.indexOf(me!) : -1;
  const opponents = inGame ? [...g.order.slice(myIdx + 1), ...g.order.slice(0, myIdx)] : g.order;
  const m = g.moves;
  const defendTargets = selected ? m.defend[selected] ?? [] : [];
  const canTransferSelected = !!selected && m.transfer.includes(selected);

  function clickHand(c: CardCode) {
    if (busy || finished) return;
    if (m.attack.includes(c)) return act({ type: "attack", card: c });
    const targets = m.defend[c] ?? [];
    const unbeaten = g!.table.filter((t) => !t.d).length;
    if (targets.length === 1 && unbeaten === 1 && !m.transfer.includes(c)) return act({ type: "defend", card: c, target: targets[0] });
    if (targets.length || m.transfer.includes(c)) return setSelected(selected === c ? null : c);
  }

  function clickPair(i: number) {
    if (busy || !selected || !defendTargets.includes(i)) return;
    act({ type: "defend", card: selected, target: i });
  }

  let status = "";
  if (finished) status = g.loser ? `${names[g.loser] ?? "?"} is the durak!` : "Draw — nobody is the durak!";
  else if (me === g.defender) {
    if (g.phase === "taking") status = "You are taking — others may throw in more cards";
    else if (g.table.length === 0) status = `${names[g.attacker]} is about to attack you`;
    else if (g.table.every((t) => t.d)) status = "All beaten — waiting for the others to throw in or click Done";
    else status = selected ? "Click a highlighted card on the table to beat it" : "Defend: pick a card from your hand, or take";
  } else if (me === g.attacker && g.table.length === 0) status = "Your attack — play any card";
  else if (g.phase === "taking")
    status = `${names[g.defender]} is taking${m.attack.length ? " — throw in more or click Done" : m.pass ? " — click Done to continue" : ""}`;
  else if (m.attack.length) status = m.pass ? "You can throw in a card or click Done" : "You can throw in a card";
  else if (m.pass) status = "Nothing to throw in — click Done (the others can't tell)";
  else status = `${names[g.attacker]} → ${names[g.defender]}`;

  const seat = (p: string) => {
    const badges = [];
    if (!finished && p === g.attacker) badges.push(<span key="a" className="chip gold">⚔ attacks</span>);
    if (!finished && p === g.defender) badges.push(<span key="d" className="chip red">🛡 {g.phase === "taking" ? "takes" : "defends"}</span>);
    if (!finished && g.passed.includes(p)) badges.push(<span key="p" className="chip green">✓ done</span>);
    if (g.out.includes(p)) badges.push(<span key="o" className="chip green">out #{g.out.indexOf(p) + 1}</span>);
    if (finished && g.loser === p) badges.push(<span key="l" className="chip red">🃏 durak</span>);
    return badges;
  };
  const online = (p: string) => view.players.find((x) => x.id === p)?.online ?? false;

  return (
    <section className="felt">
      <div className="opponents">
        {opponents.map((p) => {
          const n = g.handCounts[p] ?? 0;
          return (
            <div key={p} data-seat={p} className={`seat ${!finished && (p === g.defender || (p === g.attacker && g.table.length === 0)) ? "active" : ""}`}>
              <div className="name">
                <span className={`dot ${online(p) ? "on" : ""}`} />
                {names[p] ?? "(left)"}
                <span className="muted small">({n})</span>
              </div>
              <div className="fan">
                {Array.from({ length: Math.min(n, 12) }, (_, i) => (
                  <CardBack key={i} size="sm" color={back} />
                ))}
              </div>
              <div className="badges">{seat(p)}</div>
            </div>
          );
        })}
      </div>

      <div className="middle">
        <div className="deck">
          {g.deckCount > 0 ? (
            <>
              <div className="trump">
                <TrumpCard code={g.trumpCard} />
              </div>
              {g.deckCount > 1 && (
                <div className="stack-card">
                  <CardBack size="md" color={back} />
                </div>
              )}
              <div className="count">{g.deckCount}</div>
            </>
          ) : (
            <div className="trump-only">
              <span className="muted">Trump</span>
              <span className="trump-big">
                <SuitText suit={g.trumpSuit} />
              </span>
              <span className="muted small">deck empty</span>
            </div>
          )}
        </div>

        <div className="tablecards">
          {g.table.length === 0 && !finished && <span className="muted">Table is empty</span>}
          {finished && <ResultBanner view={view} />}
          {g.table.map((t, i) => (
            <div key={t.a} className={`pair ${defendTargets.includes(i) ? "target" : ""}`} onClick={() => clickPair(i)}>
              {[t.a, t.d].map((c) => {
                if (!c) return null;
                const from = playedBy[c] ?? me;
                return <ThrownCard key={c} code={c} from={from} isMe={!!me && from === me} handClick={handClick} ready={ready} />;
              })}
            </div>
          ))}
        </div>

        <div className="discard">
          <div className="pile">{g.discardCount > 0 && <CardBack size="md" color={back} />}</div>
          Discard: {g.discardCount}
        </div>
      </div>

      <div className="status">{status}</div>

      <div className="actions">
        {finished && isHost && (
          <button className="btn primary big" disabled={busy || view.players.length < 2} onClick={() => act({ type: "start" })}>
            New game
          </button>
        )}
        {finished && !isHost && <span className="muted">Waiting for the host to start a new game…</span>}
        {m.take && (
          <button className="btn danger big" disabled={busy} onClick={() => act({ type: "take" })}>
            Take cards
          </button>
        )}
        {canTransferSelected && (
          <button className="btn primary big" disabled={busy} onClick={() => act({ type: "transfer", card: selected })}>
            Transfer with <CardText code={selected!} />
          </button>
        )}
        {m.pass && (
          <button className="btn big" disabled={busy} onClick={() => act({ type: "pass" })}>
            {g.phase === "taking" ? "Done — let them take" : "Done (Beaten)"}
          </button>
        )}
      </div>

      {inGame && (
        <>
          <div
            className="myhand"
            data-seat={me}
            onClickCapture={(e) => {
              const el = (e.target as HTMLElement).closest(".card");
              if (el) handClick.current = el.getBoundingClientRect();
            }}
          >
            {g.myHand.map((c) => {
              const playable = m.attack.includes(c) || !!m.defend[c] || m.transfer.includes(c);
              return (
                <Card
                  key={c}
                  code={c}
                  size="lg"
                  playable={playable && !busy}
                  selected={selected === c}
                  dim={!playable && !finished && (me === g.defender || m.attack.length > 0)}
                  onClick={playable ? () => clickHand(c) : undefined}
                />
              );
            })}
            {g.myHand.length === 0 && !finished && <span className="muted">You have no cards left — you are out!</span>}
          </div>
          <div className="me-bar">
            <b>{view.me?.name}</b>
            {seat(me!)}
          </div>
        </>
      )}
    </section>
  );
}

function ResultBanner({ view }: { view: RoomView }) {
  const r = view.lastResult;
  if (!r) return null;
  return (
    <div className="banner" style={{ marginBottom: 12 }}>
      {r.status === "finished" ? (
        <div className="big">{r.loserName ? `🃏 ${r.loserName} is the durak!` : "Draw!"}</div>
      ) : (
        <>
          <div className="big">Game {r.status}</div>
          <div className="muted">{r.reason}</div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ side panels

function PlayersPanel({ view, busy, act }: { view: RoomView; busy: boolean; act: (b: Record<string, unknown>) => void }) {
  const me = view.me?.id;
  const isHost = !!me && view.room.hostId === me;
  const playing = view.room.status === "playing";
  return (
    <section className="panel">
      <h3>
        Players {view.players.length}/{view.room.settings.maxPlayers}
      </h3>
      <div className="stack" style={{ gap: 6 }}>
        {view.players.map((p) => (
          <div key={p.id} className="spread">
            <span className="row" style={{ gap: 6 }}>
              <span className={`dot ${p.online ? "on" : ""}`} title={p.online ? "online" : "offline"} />
              {p.name}
              {p.isHost && <span className="chip gold">host</span>}
              {p.id === me && <span className="chip">you</span>}
            </span>
            {isHost && p.id !== me && (!playing || !p.online) && (
              <button
                className="btn small"
                disabled={busy}
                onClick={() => {
                  if (!playing || confirm(`Removing ${p.name} ends the current game. Continue?`)) act({ type: "kick", playerId: p.id });
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function LogPanel({ view }: { view: RoomView }) {
  const names = Object.fromEntries(view.players.map((p) => [p.id, p.name]));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [view.log.length]);
  return (
    <section className="panel">
      <h3>Game log</h3>
      <div className="log" ref={ref}>
        {view.log.length === 0 && <span className="muted">Nothing yet.</span>}
        {view.log.map((e) => (
          <div key={e.seq}>{describeEvent(e, { ...names, ...(e.playerId && e.playerName ? { [e.playerId]: e.playerName } : {}) })}</div>
        ))}
      </div>
    </section>
  );
}
