import { body, handle } from "@/lib/http";
import { playerTokenHash } from "@/lib/auth";
import { createRoom, HttpError, listRooms } from "@/lib/rooms";
import type { GameSettings } from "@/lib/durak";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => ({ rooms: await listRooms() }));
}

export async function POST(req: Request) {
  return handle(async () => {
    const tokenHash = playerTokenHash(req);
    if (!tokenHash) throw new HttpError(400, "Missing player token");
    const b = await body(req);
    return createRoom({
      tokenHash,
      playerName: b.playerName,
      roomName: b.roomName,
      password: b.password,
      settings: (b.settings ?? {}) as Partial<GameSettings>,
    });
  });
}
