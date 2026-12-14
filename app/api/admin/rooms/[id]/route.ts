import { body, handle, requireAdmin } from "@/lib/http";
import { adminRoom, adminRoomAction, HttpError } from "@/lib/rooms";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    await requireAdmin();
    return adminRoom(id);
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    await requireAdmin();
    const b = await body(req);
    if (b.type === "cancel" || b.type === "delete") return adminRoomAction(id, { type: b.type });
    if (b.type === "kick" && typeof b.playerId === "string") return adminRoomAction(id, { type: "kick", playerId: b.playerId });
    throw new HttpError(400, "Unknown admin action");
  });
}
