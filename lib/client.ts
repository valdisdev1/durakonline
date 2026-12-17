"use client";

import { useEffect, useRef } from "react";

const TOKEN_KEY = "durak.token";
const NAME_KEY = "durak.name";

/** Anonymous per-browser identity. The server only stores a hash of it. */
export function getToken(): string {
  let t = localStorage.getItem(TOKEN_KEY);
  if (!t) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    t = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(TOKEN_KEY, t);
  }
  return t;
}

export function getSavedName(): string {
  return localStorage.getItem(NAME_KEY) ?? "";
}
export function saveName(n: string) {
  localStorage.setItem(NAME_KEY, n);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", "x-player-token": getToken() },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/**
 * Polls `fn` repeatedly. `delay` is re-evaluated after every call so callers can
 * poll faster during a game and slower when idle; hidden tabs poll rarely.
 */
export function usePolling(fn: () => Promise<void>, delay: (failed: boolean) => number, deps: unknown[]) {
  const fnRef = useRef(fn);
  const delayRef = useRef(delay);
  fnRef.current = fn;
  delayRef.current = delay;
  useEffect(() => {
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (running) return;
      running = true;
      let failed = false;
      try {
        await fnRef.current();
      } catch {
        failed = true; // the caller surfaces its own errors; we just back off
      }
      running = false;
      if (stopped) return;
      const d = delayRef.current(failed);
      timer = setTimeout(tick, document.hidden ? Math.max(8000, d) : d);
    };
    const onVisible = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        tick();
      }
    };
    tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
