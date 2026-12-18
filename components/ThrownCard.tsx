"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Card as CardCode } from "@/lib/durak";
import { Card } from "./Card";

/**
 * A card on the table. When it first appears it flies in from whoever played it:
 * from the clicked card for our own moves, otherwise from that player's seat.
 */
export function ThrownCard({
  code,
  from,
  isMe,
  handClick,
  ready,
}: {
  code: CardCode;
  from: string | undefined;
  isMe: boolean;
  handClick: RefObject<DOMRect | null>;
  ready: RefObject<boolean>; // false during the first render, so joining mid-game doesn't replay the table
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ready.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seat = from ? document.querySelector(`[data-seat="${from}"]`)?.getBoundingClientRect() : undefined;
    const start = (isMe && handClick.current) || seat;
    if (isMe) handClick.current = null;
    if (!start) return;
    const end = el.getBoundingClientRect();
    const dx = start.left + start.width / 2 - (end.left + end.width / 2);
    const dy = start.top + start.height / 2 - (end.top + end.height / 2);
    const spin = dx >= 0 ? 16 : -16;
    const anim = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg) scale(${isMe ? 1.15 : 0.7})`, opacity: isMe ? 1 : 0.4, zIndex: 50 },
        { transform: "translate(0, 0) rotate(0deg) scale(1.08)", opacity: 1, zIndex: 50, offset: 0.8 },
        { transform: "none", opacity: 1, zIndex: 50 },
      ],
      { duration: 340, easing: "cubic-bezier(.2,.75,.3,1)" },
    );
    return () => anim.cancel();
    // Only on mount: each card on the table is keyed by its code.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="thrown" ref={ref}>
      <Card code={code} />
    </div>
  );
}
