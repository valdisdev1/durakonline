import type { GameEvent } from "@/lib/durak";
import { CardText } from "./Card";

/** Human readable line for a game event. `names` maps player id -> name. */
export function describeEvent(e: GameEvent & { loserName?: string | null }, names: Record<string, string>, showHidden = false) {
  const who = (e.playerId && names[e.playerId]) || "Someone";
  switch (e.type) {
    case "start":
      return (
        <>
          Game started — trump {e.card && <CardText code={e.card} />}. <b>{who}</b> attacks first.
        </>
      );
    case "attack":
      return (
        <>
          <b>{who}</b> plays {e.card && <CardText code={e.card} />}
        </>
      );
    case "defend":
      return (
        <>
          <b>{who}</b> beats with {e.card && <CardText code={e.card} />}
        </>
      );
    case "transfer":
      return (
        <>
          <b>{who}</b> transfers with {e.card && <CardText code={e.card} />}
        </>
      );
    case "take":
      return (
        <>
          <b>{who}</b> takes
        </>
      );
    case "pass":
      return (
        <>
          <b>{who}</b>: done
        </>
      );
    case "bout_end":
      return e.taken ? (
        <>
          <b>{who}</b> picked up {e.cards?.length ?? 0} cards
          {showHidden && e.cards && <> ({e.cards.map((c) => <CardText key={c} code={c} />)})</>}
        </>
      ) : (
        <>Beaten — {e.cards?.length ?? 0} cards to the discard</>
      );
    case "draw":
      return (
        <>
          Draw:{" "}
          {Object.entries(e.drawn ?? {})
            .map(([p, n]) => `${names[p] ?? "?"} +${n}`)
            .join(", ")}
          {showHidden && e.cards && <> ({e.cards.map((c, i) => <CardText key={i} code={c} />)})</>}
        </>
      );
    case "player_out":
      return (
        <>
          <b>{who}</b> is out of cards 🎉
        </>
      );
    case "game_end": {
      const loser = e.loserName ?? (e.loser ? names[e.loser] : null);
      return loser ? (
        <>
          🃏 <b>{loser}</b> is the durak!
        </>
      ) : (
        <>Game ended in a draw</>
      );
    }
    default:
      return <>{e.type}</>;
  }
}
