import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Where a tooltip points, in the window's own pixels. */
interface Spot {
  /** Centre of what it points at. */
  x: number;
  top: number;
  bottom: number;
}

const WIDTH = 196;
const EDGE = 8;

/**
 * One tooltip for a chart: `show` it at an element (or a slice of one) with whatever that
 * mark stands for, and `hide` it. It also goes away on Escape, when the page scrolls, and on
 * a tap anywhere outside an element marked `data-tips` (a finger has no "pointer leaves").
 */
export function useTip<T>() {
  const [tip, setTip] = useState<{ data: T; spot: Spot } | null>(null);
  const show = useCallback((target: Element | { left: number; width: number; top: number; bottom: number }, data: T) => {
    const box = target instanceof Element ? target.getBoundingClientRect() : target;
    setTip({ data, spot: { x: box.left + box.width / 2, top: box.top, bottom: box.bottom } });
  }, []);
  const hide = useCallback(() => setTip(null), []);
  const open = tip !== null;
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (event.type === "keydown" && (event as KeyboardEvent).key !== "Escape") return;
      if (event.type === "pointerdown" && (event.target as Element | null)?.closest?.("[data-tips]")) return;
      setTip(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    window.addEventListener("scroll", away, { passive: true, capture: true });
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
      window.removeEventListener("scroll", away, { capture: true });
    };
  }, [open]);
  return { tip, show, hide };
}

interface Props {
  spot: Spot;
  /** Small capitals over the title: usually the time. */
  kicker: string;
  title: string;
  children?: ReactNode;
}

/** The page's tooltip: a dark card with a pointer, above its mark or below when there is no room. */
export function ChartTip({ spot, kicker, title, children }: Props) {
  const below = spot.top < 170;
  const half = WIDTH / 2;
  const centre = Math.min(Math.max(spot.x, half + EDGE), window.innerWidth - half - EDGE);
  const style = { left: spot.x, top: below ? spot.bottom : spot.top, "--nudge": `${centre - spot.x}px` } as CSSProperties;
  return createPortal(
    <div className={below ? "snowtip snowtip--below" : "snowtip"} style={style} aria-hidden="true">
      <span className="snowtip__when">{kicker}</span>
      <strong>{title}</strong>
      {children}
    </div>,
    document.body,
  );
}

/** A line in a tooltip: a color swatch (optional), a name and a figure at the right. */
export function TipRow({ color, label, value, quiet }: { color?: string; label: string; value?: string; quiet?: boolean }) {
  return (
    <span className={quiet ? "snowtip__rate snowtip__rate--dry" : "snowtip__rate"}>
      {color && <i style={{ background: color }} />} {label}
      {value && <b className="mono">{value}</b>}
    </span>
  );
}
