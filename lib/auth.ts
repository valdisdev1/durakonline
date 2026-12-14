import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual, randomInt } from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE = "durak_admin";
const ADMIN_TTL_MS = 12 * 60 * 60 * 1000;

export function sha256(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

export function randomId(len = 10) {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < len; i++) s += alphabet[randomInt(alphabet.length)];
  return s;
}

export const secureRng = () => randomInt(0, 2 ** 32) / 2 ** 32;

// ---------------------------------------------------------- room passwords

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pw, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(pw, salt, 32);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// ---------------------------------------------------------- player identity

/** Players are anonymous: the browser keeps a random token and sends it in this header. */
export function playerTokenHash(req: Request): string | null {
  const t = req.headers.get("x-player-token");
  if (!t || t.length < 16 || t.length > 200) return null;
  return sha256(t);
}

// ---------------------------------------------------------- admin session

function adminSecret() {
  const s = process.env.ADMIN_SECRET || process.env.ADMIN_PASSWORD;
  if (!s) throw new Error("ADMIN_PASSWORD is not set");
  return s;
}

function sign(payload: string) {
  return createHmac("sha256", adminSecret()).update(payload).digest("hex");
}

export function checkAdminPassword(pw: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  const a = Buffer.from(sha256(pw));
  const b = Buffer.from(sha256(expected));
  return timingSafeEqual(a, b);
}

export function makeAdminCookie(): string {
  const exp = Date.now() + ADMIN_TTL_MS;
  return `${exp}.${sign(`admin:${exp}`)}`;
}

export async function isAdmin(): Promise<boolean> {
  const jar = await cookies();
  const v = jar.get(ADMIN_COOKIE)?.value;
  if (!v) return false;
  const [expStr, sig] = v.split(".");
  const exp = Number(expStr);
  if (!exp || exp < Date.now() || !sig) return false;
  try {
    const good = Buffer.from(sign(`admin:${exp}`));
    const got = Buffer.from(sig);
    return good.length === got.length && timingSafeEqual(good, got);
  } catch {
    return false;
  }
}

export const ADMIN_COOKIE_MAX_AGE = ADMIN_TTL_MS / 1000;
