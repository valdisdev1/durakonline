import { NextResponse } from "next/server";
import { HttpError } from "./rooms";
import { isAdmin } from "./auth";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handle(fn: () => Promise<unknown>) {
  try {
    return json(await fn());
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    const msg = e instanceof Error && /DATABASE_URL|ADMIN_PASSWORD/.test(e.message) ? e.message : "Server error";
    return json({ error: msg }, 500);
  }
}

export async function requireAdmin() {
  if (!(await isAdmin())) throw new HttpError(401, "Admin login required");
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? b : {};
  } catch {
    return {};
  }
}
