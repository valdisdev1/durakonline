// Random self-play smoke test for the engine: node --experimental-strip-types scripts/engine-test.ts
import { applyAction, beats, createGame, legalMoves, type Action, type GameSettings, type GameState } from "../lib/durak.ts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error("Assertion failed: " + msg);
}

let seed = 12345;
const rng = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x80000000;
};

function totalCards(s: GameState) {
  return (
    s.deck.length +
    s.discard.length +
    s.table.reduce((n, t) => n + (t.d ? 2 : 1), 0) +
    Object.values(s.hands).reduce((n, h) => n + h.length, 0)
  );
}

assert(beats("6S", "7S", "H"), "higher same suit beats");
assert(!beats("7S", "6S", "H"), "lower same suit loses");
assert(beats("AS", "6H", "H"), "trump beats non-trump");
assert(!beats("6H", "AS", "H"), "non-trump can't beat trump");

// A thrower without a matching card must not be skipped, and is still offered "done".
{
  let { state } = createGame(["a", "b", "c"], { deckSize: 36, variant: "podkidnoy", throwIn: "all", maxPlayers: 3, firstBoutLimit: 5 }, rng);
  state = { ...state, trumpSuit: "H", attacker: "a", defender: "b", hands: { a: ["6S", "9D"], b: ["7S", "KD"], c: ["QC", "JC"] } };
  state = applyAction(state, "a", { type: "attack", card: "6S" }).state;
  assert(!legalMoves(state, "c").pass, "no done button while a card is unbeaten");
  state = applyAction(state, "b", { type: "defend", card: "7S", target: 0 }).state;
  assert(state.table.length === 1, "bout waits although nobody can throw in");
  assert(legalMoves(state, "a").pass && legalMoves(state, "c").pass, "both attackers must confirm");
  state = applyAction(state, "a", { type: "pass" }).state;
  assert(state.table.length === 1, "bout still waits for c");
  state = applyAction(state, "c", { type: "pass" }).state;
  assert(state.table.length === 0 && state.boutNo === 2, "bout ends after everyone is done");
}

const results = { games: 0, draws: 0, moves: 0, transfers: 0 };
const configs: GameSettings[] = [];
for (const deckSize of [24, 36, 52] as const)
  for (const variant of ["podkidnoy", "perevodnoy"] as const)
    for (const throwIn of ["all", "neighbors"] as const)
      for (let players = 2; players <= Math.min(6, deckSize / 6); players++)
        configs.push({ deckSize, variant, throwIn, maxPlayers: players, firstBoutLimit: 5 });

for (const cfg of configs) {
  for (let g = 0; g < 40; g++) {
    const ids = Array.from({ length: cfg.maxPlayers }, (_, i) => "p" + i);
    let { state } = createGame(ids, cfg, rng);
    const total = totalCards(state);
    assert(total === cfg.deckSize, "deck size");
    let steps = 0;
    while (state.phase !== "finished") {
      assert(steps++ < 5000, "game did not terminate");
      const options: [string, Action][] = [];
      for (const p of ids) {
        const m = legalMoves(state, p);
        for (const c of m.attack) options.push([p, { type: "attack", card: c }]);
        for (const [c, ts] of Object.entries(m.defend)) for (const t of ts) options.push([p, { type: "defend", card: c, target: t }]);
        for (const c of m.transfer) options.push([p, { type: "transfer", card: c }]);
        if (m.take) options.push([p, { type: "take" }]);
        if (m.pass) options.push([p, { type: "pass" }]);
      }
      assert(options.length > 0, "stuck: no legal moves " + JSON.stringify({ ...state, deck: state.deck.length }));
      // Bias towards defending / passing so games finish in reasonable time.
      const defendOpts = options.filter(([, a]) => a.type === "defend");
      const pick = defendOpts.length && rng() < 0.7 ? defendOpts[Math.floor(rng() * defendOpts.length)] : options[Math.floor(rng() * options.length)];
      if (pick[1].type === "transfer") results.transfers++;
      state = applyAction(state, pick[0], pick[1]).state;
      results.moves++;
      assert(totalCards(state) === total, "card conservation");
      assert(state.table.length <= 6, "table limit");
      if (state.phase !== "finished") {
        assert(state.hands[state.attacker].length > 0 || state.table.length > 0, "attacker has cards at bout start");
        assert(state.attacker !== state.defender, "attacker != defender");
      }
    }
    results.games++;
    if (state.loser === null) results.draws++;
  }
}
console.log("OK", results);
