import { handle } from "@/lib/http";
import { playerTokenHash } from "@/lib/auth";
import { getRoomView } from "@/lib/rooms";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(() => getRoomView(id, playerTokenHash(req)));
}
