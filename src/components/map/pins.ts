import { snowShort } from "../../conditions";

export const CAMERA_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3"/></svg>';


export interface Town {
  name: string;
  lat: number;
  lon: number;
  /** Forecast snow for the next 24 hours, inches. */
  snow: number | null;
  /** Wausau or the far end of a route: labelled at every zoom. */
  major: boolean;
  areas: string[];
}

export const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A town's name as a small plate, with its forecast snow when there is any. */
export const townHtml = (town: Town, mine: boolean) => {
  const snowy = town.snow !== null && town.snow >= 0.1;
  const depth = !snowy ? "" : town.snow! >= 6 ? " map-town--heavy" : town.snow! >= 2 ? " map-town--some" : "";
  return (
    `<span class="map-town${mine ? " map-town--mine" : ""}${depth}" data-town="${escape(town.name)}">${escape(town.name)}` +
    (snowy ? `<b>${snowShort(town.snow!)}</b>` : "") +
    "</span>"
  );
};

/** A pin on the map: plain HTML, so the page's own styles dress it. */
export interface Pin {
  key: string;
  className: string;
  html: string;
  lat: number;
  lon: number;
  size?: [number, number];
  /** Pixels right and down from the point. */
  offset?: [number, number];
  opacity?: number;
  z?: number;
  label?: string;
  onClick?: (el: HTMLElement) => void;
  onEnter?: () => void;
  onLeave?: () => void;
  /** Where pins would overlap, the higher rank stays and the other waits for a closer zoom. */
  rank: number;
  /** Never hidden, whatever it overlaps. */
  keep?: boolean;
  /** The space it takes when that is not `size` (a town's plate), and how far up it sits. */
  box?: [number, number];
  lift?: number;
  /** A town's plate: cameras may sit against it, as they are the way into the live pictures. */
  plate?: boolean;
  camera?: boolean;
}

/** Drops the pins that would sit on top of a more important one at this zoom. */
export function declutter(pins: Pin[], zoom: number): Pin[] {
  const placed: [number, number, number, number, boolean][] = [];
  const shown = new Set<Pin>();
  for (const pin of [...pins].sort((a, b) => b.rank - a.rank)) {
    const at = worldPx(pin.lat, pin.lon, zoom);
    const [width, height] = pin.box ?? pin.size ?? [0, 0];
    const x = at.x + (pin.offset?.[0] ?? 0);
    const y = at.y + (pin.offset?.[1] ?? 0) + (pin.lift ?? 0);
    // Two pixels of overlap is not worth hiding a pin for.
    const rect: [number, number, number, number, boolean] = [x - width / 2 + 2, y - height / 2 + 2, x + width / 2 - 2, y + height / 2 - 2, Boolean(pin.plate)];
    const hit = placed.some((other) => !(pin.camera && other[4]) && rect[0] < other[2] && rect[2] > other[0] && rect[1] < other[3] && rect[3] > other[1]);
    if (hit && !pin.keep) continue;
    placed.push(rect);
    shown.add(pin);
  }
  return pins.filter((pin) => shown.has(pin));
}

/** Cameras closer than this on screen share one pin until the reader zooms in. */
export const CLUSTER_PX = 34;
export const CLUSTER_BELOW_ZOOM = 11;
export const worldPx = (lat: number, lon: number, zoom: number) => {
  const scale = 256 * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
};
