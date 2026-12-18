// Durak game engine. Pure functions over a serialisable state object.
// Cards are strings: rank char + suit char, e.g. "6S", "TH" (ten of hearts), "AD".

export type Suit = "S" | "H" | "D" | "C";
export type Card = string;

export type Variant = "podkidnoy" | "perevodnoy";
export type ThrowIn = "all" | "neighbors";

export const CARD_BACKS = ["red", "blue", "green", "purple", "black", "gold"] as const;
export type CardBackColor = (typeof CARD_BACKS)[number];

export interface GameSettings {
  maxPlayers: number; // 2..6
  deckSize: 24 | 36 | 52;
  variant: Variant; // throw-in only, or with transfers
  throwIn: ThrowIn; // who may throw extra cards at the defender
  firstBoutLimit: 5 | 6; // max attack cards in the very first bout
  cardBack?: CardBackColor; // cosmetic; missing in rooms created before it existed
}

export const DEFAULT_SETTINGS: GameSettings = {
  maxPlayers: 4,
  deckSize: 36,
  variant: "podkidnoy",
  throwIn: "all",
  firstBoutLimit: 5,
  cardBack: "red",
};

export const HAND_SIZE = 6;
export const BOUT_LIMIT = 6;

export interface TablePair {
  a: Card; // attacking card
  d: Card | null; // defending card
}

export interface GameEvent {
  seq: number;
  type:
    | "start"
    | "attack"
    | "defend"
    | "transfer"
    | "take"
    | "pass"
    | "bout_end"
    | "draw"
    | "player_out"
    | "game_end";
  playerId?: string;
  card?: Card;
  target?: number; // index of table pair beaten
  taken?: boolean;
  cards?: Card[]; // cards involved (taken / discarded / drawn)
  drawn?: Record<string, number>; // per-player draw counts (public)
  loser?: string | null;
  ts: number;
}

export interface GameState {
  settings: GameSettings;
  order: string[]; // seat order of player ids
  deck: Card[]; // index 0 = top; last card is the face-up trump
  trumpCard: Card;
  trumpSuit: Suit;
  discard: Card[];
  hands: Record<string, Card[]>;
  table: TablePair[];
  attacker: string; // main attacker
  defender: string;
  phase: "attack" | "taking" | "finished";
  passed: string[]; // throwers who said "done" this bout (reset when new cards appear)
  boutNo: number;
  out: string[]; // players who got rid of all cards, in order
  loser: string | null; // the durak (null = draw)
  seq: number;
}

export type Action =
  | { type: "attack"; card: Card }
  | { type: "defend"; card: Card; target: number }
  | { type: "transfer"; card: Card }
  | { type: "take" }
  | { type: "pass" };

export class GameError extends Error {}

// ---------------------------------------------------------------- cards

const RANK_CHARS = "23456789TJQKA";
const SUITS: Suit[] = ["S", "H", "D", "C"];

export function rankOf(c: Card): number {
  return RANK_CHARS.indexOf(c[0]) + 2;
}
export function suitOf(c: Card): Suit {
  return c[1] as Suit;
}
export function rankLabel(c: Card): string {
  return c[0] === "T" ? "10" : c[0];
}
export const SUIT_SYMBOL: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };

export function buildDeck(size: 24 | 36 | 52): Card[] {
  const minRank = size === 24 ? 9 : size === 36 ? 6 : 2;
  const deck: Card[] = [];
  for (const s of SUITS) {
    for (let r = minRank; r <= 14; r++) deck.push(RANK_CHARS[r - 2] + s);
  }
  return deck;
}

export function beats(attack: Card, defend: Card, trump: Suit): boolean {
  const as = suitOf(attack);
  const ds = suitOf(defend);
  if (as === ds) return rankOf(defend) > rankOf(attack);
  return ds === trump && as !== trump;
}

export function sortHand(hand: Card[], trump: Suit): Card[] {
  const suitOrder = (s: Suit) => (s === trump ? 10 : SUITS.indexOf(s));
  return [...hand].sort((x, y) => suitOrder(suitOf(x)) - suitOrder(suitOf(y)) || rankOf(x) - rankOf(y));
}

export function maxPlayersForDeck(size: number): number {
  return Math.min(6, Math.floor(size / HAND_SIZE));
}

export function normalizeSettings(input: Partial<GameSettings> | undefined): GameSettings {
  const s = { ...DEFAULT_SETTINGS, ...(input ?? {}) };
  const deckSize = ([24, 36, 52] as const).includes(Number(s.deckSize) as 24) ? (Number(s.deckSize) as 24 | 36 | 52) : 36;
  const maxPlayers = Math.max(2, Math.min(maxPlayersForDeck(deckSize), Math.floor(Number(s.maxPlayers) || 4)));
  return {
    deckSize,
    maxPlayers,
    variant: s.variant === "perevodnoy" ? "perevodnoy" : "podkidnoy",
    throwIn: s.throwIn === "neighbors" ? "neighbors" : "all",
    firstBoutLimit: Number(s.firstBoutLimit) === 6 ? 6 : 5,
    cardBack: CARD_BACKS.find((c) => c === s.cardBack) ?? "red",
  };
}

// ---------------------------------------------------------------- setup

export type Rng = () => number; // [0,1)

function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createGame(
  playerIds: string[],
  settingsIn: GameSettings,
  rng: Rng = Math.random,
): { state: GameState; events: GameEvent[] } {
  const settings = normalizeSettings(settingsIn);
  if (playerIds.length < 2) throw new GameError("Need at least 2 players");
  if (playerIds.length * HAND_SIZE > settings.deckSize) throw new GameError("Too many players for this deck");

  const deck = shuffle(buildDeck(settings.deckSize), rng);
  const trumpCard = deck[deck.length - 1];
  const trumpSuit = suitOf(trumpCard);
  const hands: Record<string, Card[]> = {};
  for (const p of playerIds) hands[p] = [];
  for (let i = 0; i < HAND_SIZE; i++) for (const p of playerIds) hands[p].push(deck.shift()!);

  // First attacker: lowest trump in hand; otherwise random.
  let attacker = playerIds[Math.floor(rng() * playerIds.length)];
  let lowest = 99;
  for (const p of playerIds) {
    for (const c of hands[p]) {
      if (suitOf(c) === trumpSuit && rankOf(c) < lowest) {
        lowest = rankOf(c);
        attacker = p;
      }
    }
  }
  const ai = playerIds.indexOf(attacker);
  const defender = playerIds[(ai + 1) % playerIds.length];

  const state: GameState = {
    settings,
    order: [...playerIds],
    deck,
    trumpCard,
    trumpSuit,
    discard: [],
    hands,
    table: [],
    attacker,
    defender,
    phase: "attack",
    passed: [],
    boutNo: 1,
    out: [],
    loser: null,
    seq: 0,
  };
  const events: GameEvent[] = [];
  pushEvent(state, events, { type: "start", playerId: attacker, card: trumpCard });
  return { state, events };
}

// ---------------------------------------------------------------- helpers

function pushEvent(state: GameState, events: GameEvent[], e: Omit<GameEvent, "seq" | "ts">) {
  state.seq += 1;
  events.push({ ...e, seq: state.seq, ts: Date.now() });
}

function hasCards(state: GameState, p: string) {
  return (state.hands[p]?.length ?? 0) > 0;
}

/** Next player after `from` (seat order) who still holds cards, excluding `from` and `exclude`. */
export function nextActive(state: GameState, from: string, exclude: string[] = []): string | null {
  const n = state.order.length;
  const start = state.order.indexOf(from);
  for (let k = 1; k <= n; k++) {
    const p = state.order[(start + k) % n];
    if (p === from || exclude.includes(p)) continue;
    if (hasCards(state, p)) return p;
  }
  return null;
}

/** Players allowed to put attacking cards on the table right now (besides the defender). */
export function throwers(state: GameState): string[] {
  if (state.settings.throwIn === "all") {
    // attacker first, then the rest in seat order
    const rest = state.order.filter((p) => p !== state.attacker && p !== state.defender && hasCards(state, p));
    return [state.attacker, ...rest];
  }
  const list = [state.attacker];
  const left = nextActive(state, state.defender, [state.attacker]);
  if (left && left !== state.defender) list.push(left);
  return list;
}

function tableRanks(state: GameState): Set<number> {
  const s = new Set<number>();
  for (const t of state.table) {
    s.add(rankOf(t.a));
    if (t.d) s.add(rankOf(t.d));
  }
  return s;
}

function unbeatenCount(state: GameState) {
  return state.table.filter((t) => !t.d).length;
}

function boutLimit(state: GameState) {
  return state.boutNo === 1 ? state.settings.firstBoutLimit : BOUT_LIMIT;
}

function roomForMoreCards(state: GameState) {
  return state.table.length < boutLimit(state) && unbeatenCount(state) < state.hands[state.defender].length;
}

/** Cards `p` could legally play as an attacker / thrower right now. */
export function playableAttackCards(state: GameState, p: string): Card[] {
  if (state.phase === "finished") return [];
  if (p === state.defender) return [];
  if (state.table.length === 0) {
    if (p !== state.attacker || state.phase !== "attack") return [];
    return [...state.hands[p]];
  }
  if (!throwers(state).includes(p)) return [];
  if (!roomForMoreCards(state)) return [];
  const ranks = tableRanks(state);
  return state.hands[p].filter((c) => ranks.has(rankOf(c)));
}

export function canTransfer(state: GameState, card: Card): boolean {
  if (state.settings.variant !== "perevodnoy") return false;
  if (state.phase !== "attack" || state.table.length === 0) return false;
  if (state.table.some((t) => t.d)) return false;
  const r = rankOf(state.table[0].a);
  if (rankOf(card) !== r) return false;
  if (!state.hands[state.defender].includes(card)) return false;
  const next = nextActive(state, state.defender);
  if (!next) return false;
  if (state.table.length + 1 > boutLimit(state)) return false;
  // The new defender must have enough cards to cover everything.
  return state.hands[next].length >= state.table.length + 1;
}

export interface LegalMoves {
  attack: Card[];
  defend: Record<Card, number[]>; // hand card -> table indexes it can beat
  transfer: Card[];
  take: boolean;
  pass: boolean;
}

export function legalMoves(state: GameState, p: string): LegalMoves {
  const none: LegalMoves = { attack: [], defend: {}, transfer: [], take: false, pass: false };
  if (state.phase === "finished" || !state.hands[p]) return none;
  const moves = { ...none, defend: {} as Record<Card, number[]> };
  moves.attack = playableAttackCards(state, p);
  if (p === state.defender && state.phase === "attack") {
    for (const c of state.hands[p]) {
      const targets: number[] = [];
      state.table.forEach((t, i) => {
        if (!t.d && beats(t.a, c, state.trumpSuit)) targets.push(i);
      });
      if (targets.length) moves.defend[c] = targets;
      if (canTransfer(state, c)) moves.transfer.push(c);
    }
    moves.take = unbeatenCount(state) > 0;
  }
  // Offered whether or not the player holds a matching card. Not offered while the defender still
  // has cards to beat: their next action (beat or take) would clear the pass anyway.
  moves.pass =
    state.table.length > 0 &&
    (state.phase === "taking" || unbeatenCount(state) === 0) &&
    p !== state.defender &&
    hasCards(state, p) &&
    throwers(state).includes(p) &&
    !state.passed.includes(p);
  return moves;
}

// ---------------------------------------------------------------- actions

export function applyAction(
  prev: GameState,
  playerId: string,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  if (prev.phase === "finished") throw new GameError("Game is over");
  const state: GameState = structuredClone(prev);
  const events: GameEvent[] = [];
  const hand = state.hands[playerId];
  if (!hand) throw new GameError("You are not in this game");

  switch (action.type) {
    case "attack": {
      if (!playableAttackCards(state, playerId).includes(action.card)) throw new GameError("You can't play that card now");
      hand.splice(hand.indexOf(action.card), 1);
      state.table.push({ a: action.card, d: null });
      state.passed = [];
      pushEvent(state, events, { type: "attack", playerId, card: action.card });
      break;
    }
    case "defend": {
      if (playerId !== state.defender || state.phase !== "attack") throw new GameError("You are not defending");
      const pair = state.table[action.target];
      if (!pair || pair.d) throw new GameError("Nothing to beat there");
      if (!hand.includes(action.card)) throw new GameError("You don't have that card");
      if (!beats(pair.a, action.card, state.trumpSuit)) throw new GameError("That card doesn't beat it");
      hand.splice(hand.indexOf(action.card), 1);
      pair.d = action.card;
      state.passed = [];
      pushEvent(state, events, { type: "defend", playerId, card: action.card, target: action.target });
      break;
    }
    case "transfer": {
      if (playerId !== state.defender) throw new GameError("You are not defending");
      if (!canTransfer(state, action.card)) throw new GameError("Can't transfer with that card");
      hand.splice(hand.indexOf(action.card), 1);
      state.table.push({ a: action.card, d: null });
      const newDefender = nextActive(state, state.defender)!;
      state.attacker = state.defender;
      state.defender = newDefender;
      state.passed = [];
      pushEvent(state, events, { type: "transfer", playerId, card: action.card });
      break;
    }
    case "take": {
      if (playerId !== state.defender || state.phase !== "attack") throw new GameError("You can't take now");
      if (unbeatenCount(state) === 0) throw new GameError("Everything is beaten");
      state.phase = "taking";
      state.passed = [];
      pushEvent(state, events, { type: "take", playerId });
      break;
    }
    case "pass": {
      if (!legalMoves(state, playerId).pass) throw new GameError("You can't pass now");
      state.passed.push(playerId);
      pushEvent(state, events, { type: "pass", playerId });
      break;
    }
    default:
      throw new GameError("Unknown action");
  }

  maybeResolveBout(state, events);
  return { state, events };
}

/**
 * Ends the bout once every thrower has said "done". Players are only skipped for reasons everyone
 * can see (empty hand, card limit reached). Never skip someone for lacking a matching card: ending
 * the bout early would reveal that to the table.
 */
function maybeResolveBout(state: GameState, events: GameEvent[]) {
  if (state.table.length === 0 || state.phase === "finished") return;
  const allDone = !roomForMoreCards(state) || throwers(state).every((p) => state.passed.includes(p) || !hasCards(state, p));
  if (state.phase === "taking") {
    if (allDone) endBout(state, events, true);
    return;
  }
  if (unbeatenCount(state) === 0 && allDone) endBout(state, events, false);
}

function endBout(state: GameState, events: GameEvent[], taken: boolean) {
  const cards = state.table.flatMap((t) => (t.d ? [t.a, t.d] : [t.a]));
  const defender = state.defender;
  const attacker = state.attacker;
  if (taken) state.hands[defender].push(...cards);
  else state.discard.push(...cards);
  state.table = [];
  pushEvent(state, events, { type: "bout_end", playerId: defender, taken, cards });

  // Refill: main attacker, then everyone else clockwise, defender last.
  const n = state.order.length;
  const ai = state.order.indexOf(attacker);
  const drawOrder: string[] = [];
  for (let k = 0; k < n; k++) {
    const p = state.order[(ai + k) % n];
    if (p !== defender) drawOrder.push(p);
  }
  drawOrder.push(defender);
  const drawn: Record<string, number> = {};
  const drawnCards: Card[] = [];
  for (const p of drawOrder) {
    if (state.out.includes(p)) continue;
    while (state.hands[p].length < HAND_SIZE && state.deck.length > 0) {
      const c = state.deck.shift()!;
      state.hands[p].push(c);
      drawnCards.push(c);
      drawn[p] = (drawn[p] ?? 0) + 1;
    }
  }
  if (Object.keys(drawn).length) pushEvent(state, events, { type: "draw", drawn, cards: drawnCards });

  // Players with no cards left (deck exhausted) are out.
  if (state.deck.length === 0) {
    for (const p of state.order) {
      if (!state.out.includes(p) && state.hands[p].length === 0) {
        state.out.push(p);
        pushEvent(state, events, { type: "player_out", playerId: p });
      }
    }
  }

  const active = state.order.filter((p) => state.hands[p].length > 0);
  if (active.length <= 1) {
    state.phase = "finished";
    state.loser = active[0] ?? null;
    state.passed = [];
    pushEvent(state, events, { type: "game_end", loser: state.loser });
    return;
  }

  let nextAttacker: string;
  if (taken) nextAttacker = nextActive(state, defender)!;
  else nextAttacker = state.hands[defender].length > 0 ? defender : nextActive(state, defender)!;
  state.attacker = nextAttacker;
  state.defender = nextActive(state, nextAttacker)!;
  state.phase = "attack";
  state.passed = [];
  state.boutNo += 1;
}

// ---------------------------------------------------------------- views

export interface PublicGameView {
  order: string[];
  handCounts: Record<string, number>;
  myHand: Card[];
  deckCount: number;
  trumpCard: Card;
  trumpSuit: Suit;
  discardCount: number;
  table: TablePair[];
  attacker: string;
  defender: string;
  phase: GameState["phase"];
  passed: string[];
  throwers: string[];
  boutNo: number;
  out: string[];
  loser: string | null;
  settings: GameSettings;
  moves: LegalMoves;
}

export function viewFor(state: GameState, playerId: string | null): PublicGameView {
  const handCounts: Record<string, number> = {};
  for (const p of state.order) handCounts[p] = state.hands[p].length;
  return {
    order: state.order,
    handCounts,
    myHand: playerId && state.hands[playerId] ? sortHand(state.hands[playerId], state.trumpSuit) : [],
    deckCount: state.deck.length,
    trumpCard: state.trumpCard,
    trumpSuit: state.trumpSuit,
    discardCount: state.discard.length,
    table: state.table,
    attacker: state.attacker,
    defender: state.defender,
    phase: state.phase,
    passed: state.passed,
    throwers: state.phase === "finished" ? [] : throwers(state),
    boutNo: state.boutNo,
    out: state.out,
    loser: state.loser,
    settings: state.settings,
    moves: playerId ? legalMoves(state, playerId) : legalMoves(state, "__none__"),
  };
}

/** Strip hidden information from an event before showing it to players. */
export function publicEvent(e: GameEvent): GameEvent {
  if (e.type === "draw") return { ...e, cards: undefined };
  return e;
}
