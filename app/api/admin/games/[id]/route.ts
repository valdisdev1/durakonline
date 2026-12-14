import { handle, requireAdmin } from "@/lib/http";
import { adminGame, HttpError } from "@/lib/rooms";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    await requireAdmin();
    const n = Number(id);
    if (!Number.isInteger(n)) throw new HttpError(400, "Bad game id");
    return adminGame(n);
  });
}
