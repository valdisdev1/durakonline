import { handle, requireAdmin } from "@/lib/http";
import { adminListRooms, adminStats } from "@/lib/rooms";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    const [rooms, stats] = await Promise.all([adminListRooms(), adminStats()]);
    return { rooms, stats };
  });
}
