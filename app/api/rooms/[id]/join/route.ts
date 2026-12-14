import { body, handle } from "@/lib/http";
import { playerTokenHash } from "@/lib/auth";
import { HttpError, joinRoom } from "@/lib/rooms";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    const tokenHash = playerTokenHash(req);
    if (!tokenHash) throw new HttpError(400, "Missing player token");
    const b = await body(req);
    return joinRoom(id, tokenHash, b.name, b.password);
  });
}
