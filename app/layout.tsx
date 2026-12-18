import type { Metadata } from "next";
import Link from "next/link";
import { ThemePicker } from "@/components/ThemePicker";
import { DEFAULT_THEME, THEME_SCRIPT } from "@/lib/themes";
import "./globals.css";

export const metadata: Metadata = {
  title: "Durak Online",
  description: "Play Durak with friends: rooms, passwords, transfer and throw-in variants.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The head script may change data-theme before React hydrates.
    <html lang="en" data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <header className="topbar">
          <Link href="/" className="brand">
            ♠ Durak<span>Online</span>
          </Link>
          <nav className="row small">
            <Link href="/">Lobby</Link>
            <Link href="/admin" className="muted">
              Admin
            </Link>
            <ThemePicker />
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
