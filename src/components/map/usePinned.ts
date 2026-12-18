import { useEffect, type RefObject } from "react";

/**
 * Beside the cards the map is `position: sticky`. Embedded in an article the frame is
 * full height and never scrolls, so sticky has nothing to stick to; embed.js reports
 * where the frame sits in the reader's window and the map is moved to match.
 */
export function usePinned(cell: RefObject<HTMLDivElement | null>, inner: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (window.parent === window) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || e.data?.source !== "wpr-road-conditions-host") return;
      const outer = cell.current;
      const el = inner.current;
      if (!outer || !el || typeof e.data.top !== "number") return;
      const room = outer.offsetHeight - el.offsetHeight; // zero when the map is stacked under the cards
      const cellTop = outer.getBoundingClientRect().top + window.scrollY;
      const y = room > 0 ? Math.min(Math.max(-e.data.top + 12 - cellTop, 0), room) : 0;
      el.style.transform = y ? `translateY(${Math.round(y)}px)` : "";
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [cell, inner]);
}
