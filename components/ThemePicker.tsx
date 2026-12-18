"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_THEME, THEME_KEY, THEMES, type ThemeId } from "@/lib/themes";

export function ThemePicker() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(DEFAULT_THEME);
  const root = useRef<HTMLDivElement>(null);

  // The script in <head> has already applied the saved theme; just read it back.
  useEffect(() => setTheme((document.documentElement.dataset.theme as ThemeId) || DEFAULT_THEME), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(id: ThemeId) {
    document.documentElement.dataset.theme = id;
    try {
      localStorage.setItem(THEME_KEY, id);
    } catch {
      /* storage blocked: the theme still applies until the page is closed */
    }
    setTheme(id);
    setOpen(false);
  }

  return (
    <div className="theme-picker" ref={root}>
      <button type="button" className="icon-btn" aria-label="Change colour theme" aria-expanded={open} title="Change colours" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.7 0-.9.7-1.6 1.7-1.6H17a4 4 0 0 0 4-4c0-4.5-4-8-9-8Z" />
          <circle cx="7.5" cy="11.5" r="1" fill="currentColor" />
          <circle cx="10.5" cy="7.5" r="1" fill="currentColor" />
          <circle cx="15.5" cy="8" r="1" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="theme-menu">
          {THEMES.map((t) => (
            <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => pick(t.id)}>
              <span className="swatch">
                {t.swatch.map((c) => (
                  <span key={c} style={{ background: c }} />
                ))}
              </span>
              {t.label}
              {theme === t.id && <span className="tick">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
