import { body, handle } from "@/lib/http";
import { playerTokenHash } from "@/lib/auth";
import { HttpError, roomAction, type RoomAction } from "@/lib/rooms";

export const dynamic = "force-dynamic";

const ALLOWED = new Set(["start", "leave", "kick", "attack", "defend", "transfer", "take", "pass"]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    const b = await body(req);
    if (typeof b.type !== "string" || !ALLOWED.has(b.type)) throw new HttpError(400, "Unknown action");
    const action = {
      type: b.type,
      card: typeof b.card === "string" ? b.card : undefined,
      target: Number.isInteger(b.target) ? b.target : undefined,
      playerId: typeof b.playerId === "string" ? b.playerId : undefined,
    } as RoomAction;
    const view = await roomAction(id, playerTokenHash(req), action);
    return view ?? { left: true };
  });
}
