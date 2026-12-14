import type { GameSettings } from "@/lib/durak";

export function settingsSummary(s: GameSettings) {
  return [
    s.variant === "perevodnoy" ? "Transfer" : "Throw-in",
    `${s.deckSize} cards`,
    `${s.maxPlayers} players max`,
    s.throwIn === "all" ? "everyone throws in" : "neighbours throw in",
    `1st bout ≤${s.firstBoutLimit}`,
  ];
}
