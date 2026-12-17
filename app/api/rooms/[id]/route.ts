import { handle } from "@/lib/http";
import { playerTokenHash } from "@/lib/auth";
import { getRoomView, waitForChange } from "@/lib/rooms";

export const dynamic = "force-dynamic";
// Long polling holds the request open until something changes.
export const maxDuration = 30;

// Kept well under the 30 s "offline" threshold so presence stays accurate.
const LONG_POLL_MS = 15_000;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const since = Number(new URL(req.url).searchParams.get("since"));
  return handle(async () => {
    if (Number.isInteger(since) && since > 0) await waitForChange(id, since, LONG_POLL_MS, req.signal);
    return getRoomView(id, playerTokenHash(req));
  });
}
