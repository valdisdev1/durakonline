import { cookies } from "next/headers";
import { body, handle } from "@/lib/http";
import { ADMIN_COOKIE, ADMIN_COOKIE_MAX_AGE, checkAdminPassword, isAdmin, makeAdminCookie } from "@/lib/auth";
import { HttpError } from "@/lib/rooms";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => ({ admin: await isAdmin() }));
}

export async function POST(req: Request) {
  return handle(async () => {
    if (!process.env.ADMIN_PASSWORD) throw new HttpError(500, "ADMIN_PASSWORD is not configured on the server");
    const b = await body(req);
    // Small delay to slow down brute force attempts.
    await new Promise((r) => setTimeout(r, 400));
    if (!checkAdminPassword(String(b.password ?? ""))) throw new HttpError(401, "Wrong password");
    const jar = await cookies();
    jar.set(ADMIN_COOKIE, makeAdminCookie(), {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: ADMIN_COOKIE_MAX_AGE,
    });
    return { admin: true };
  });
}

export async function DELETE() {
  return handle(async () => {
    const jar = await cookies();
    jar.delete(ADMIN_COOKIE);
    return { admin: false };
  });
}
