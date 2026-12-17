import { handle, requireAdmin } from "@/lib/http";
import { databaseHost, query } from "@/lib/db";

export const dynamic = "force-dynamic";

// AWS region (as it appears in a Neon hostname) -> nearest Vercel function region.
const VERCEL_REGION_FOR: Record<string, string> = {
  "us-east-1": "iad1",
  "us-east-2": "cle1",
  "us-west-1": "sfo1",
  "us-west-2": "pdx1",
  "ca-central-1": "yul1",
  "sa-east-1": "gru1",
  "eu-central-1": "fra1",
  "eu-west-1": "dub1",
  "eu-west-2": "lhr1",
  "eu-west-3": "cdg1",
  "eu-north-1": "arn1",
  "ap-south-1": "bom1",
  "ap-southeast-1": "sin1",
  "ap-southeast-2": "syd1",
  "ap-northeast-1": "hnd1",
  "ap-northeast-2": "icn1",
  "ap-northeast-3": "kix1",
};

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    const host = databaseHost();
    const dbRegion = host.match(/\.([a-z]{2}-[a-z]+-\d)\.aws\./)?.[1] ?? null;
    const functionRegion = process.env.VERCEL_REGION ?? "local";

    const timings: number[] = [];
    for (let i = 0; i < 6; i++) {
      const t = performance.now();
      await query("SELECT 1");
      timings.push(Math.round((performance.now() - t) * 10) / 10);
    }
    const sorted = timings.slice(1).sort((a, b) => a - b);
    const roundTripMs = sorted[Math.floor(sorted.length / 2)];
    const suggested = dbRegion ? VERCEL_REGION_FOR[dbRegion] ?? null : null;

    return {
      functionRegion,
      databaseRegion: dbRegion,
      databaseHost: host.replace(/^[^.]+/, "…"), // hide the endpoint id
      firstQueryMs: timings[0],
      roundTripMs,
      suggestedFunctionRegion: suggested,
      mismatch: !!suggested && functionRegion !== "local" && suggested !== functionRegion,
      // Each move needs ~3 sequential queries end to end (save + opponent's long-poll check).
      estimatedMoveDelayMs: Math.round(roundTripMs * 3 + 75),
    };
  });
}
