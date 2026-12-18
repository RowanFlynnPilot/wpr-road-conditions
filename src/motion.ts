import { useEffect, useRef, useState, type RefObject } from "react";

const calm = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * True once the element has come into the reader's view, so a chart draws itself when it is
 * looked at and not while it is still off screen. Inside the WordPress frame the browser
 * measures against the reader's own window, so this works where the frame never scrolls.
 */
export function useSeen<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(() => calm() || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return;
    // A browser that is drawing the page reports on the element at once, in view or not. If
    // nothing is heard (a background tab, a print or screenshot pass), show it: a chart must
    // never stay blank waiting for a signal that will not come.
    let heard = false;
    const watch = new IntersectionObserver(
      (entries) => {
        heard = true;
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { threshold: 0.2 },
    );
    watch.observe(ref.current);
    const guard = window.setTimeout(() => !heard && setSeen(true), 1200);
    return () => {
      watch.disconnect();
      window.clearTimeout(guard);
    };
  }, [seen]);
  return [ref, seen];
}

/** A whole number that counts to its new value over a third of a second. */
export function useCount(target: number): number {
  const [shown, setShown] = useState(() => (calm() ? target : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (calm() || from.current === target) {
      setShown(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const begin = from.current;
    let frame = 0;
    const tick = (time: number) => {
      const done = Math.min(1, (time - start) / 420);
      const eased = 1 - (1 - done) ** 3;
      const value = Math.round(begin + (target - begin) * eased);
      from.current = value;
      setShown(value);
      if (done < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}
