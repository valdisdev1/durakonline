/** Short label for how a game ended. Works from the stored status + reason, so it covers old games too. */
export function gameStatusLabel(status: string, reason: string | null): string {
  if (status === "cancelled") {
    if (reason === "Room closed by admin") return "room deleted by admin";
    if (reason?.endsWith("was removed by admin")) return "player kicked by admin";
    return "cancelled by admin";
  }
  if (status === "abandoned") {
    if (reason?.endsWith("left the game")) return "player left";
    if (reason?.startsWith("room expired")) return "expired (inactive)";
    return "abandoned";
  }
  return status;
}

export function GameStatus({ status, reason }: { status: string; reason: string | null }) {
  const color = status === "finished" ? "green" : status === "playing" ? "gold" : status === "cancelled" ? "red" : "";
  return <span className={`chip ${color}`}>{gameStatusLabel(status, reason)}</span>;
}
