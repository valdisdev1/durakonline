"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

/** Renders children only for a logged-in admin; otherwise a login form. */
export function AdminGate({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ admin: boolean }>("/api/admin/login")
      .then((r) => setAdmin(r.admin))
      .catch(() => setAdmin(false));
  }, []);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/login", { body: { password } });
      setAdmin(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (admin === null) return <main className="container muted">Loading…</main>;
  if (!admin)
    return (
      <main className="container" style={{ maxWidth: 420 }}>
        <form className="panel stack" onSubmit={login}>
          <h1>Admin login</h1>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn primary" disabled={busy}>
            Log in
          </button>
        </form>
      </main>
    );
  return <>{children}</>;
}

export async function adminLogout() {
  await api("/api/admin/login", { method: "DELETE" });
  window.location.href = "/admin";
}

export function fmtTime(t: string | number | Date | null | undefined) {
  if (!t) return "—";
  return new Date(t).toLocaleString();
}

export function fmtDuration(a: string | Date, b: string | Date | null) {
  if (!b) return "—";
  const s = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
