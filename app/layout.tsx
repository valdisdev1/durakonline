import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Durak Online",
  description: "Play Durak with friends: rooms, passwords, transfer and throw-in variants.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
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
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
