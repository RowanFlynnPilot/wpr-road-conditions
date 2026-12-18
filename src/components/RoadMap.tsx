import maplibregl, { type GeoJSONSource, type Map as GLMap, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature, FeatureCollection } from "geojson";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { COUNTIES } from "../assets/counties";
import { track } from "../analytics";
import { restyle } from "../basemapStyle";
import {
  CONDITION_COLOR,
  CONDITION_ORDER,
  ROUTINE_COLOR,
  URGENT_COLOR,
  ago,
  eventLabel,
  isUrgent,
  snowShort,
  whenExact,
} from "../conditions";
import { conditionOf, frames, nearest } from "../replay";
import { shapeFor, type Area, type Camera, type Conditions, type LatLon, type Segment } from "../types";
import { Replay } from "./Replay";

/**
 * The map, drawn by MapLibre on OpenFreeMap's vector tiles (no key, no request limit). The
 * highways, county outlines, radar and the two Weather Service pictures are layers of the map
 * itself, under the base map's own labels; towns, cameras, sensors and incidents are HTML pins.
 * Without WebGL the map cannot draw at all, and the section says so.
 */
const WAUSAU: LatLon = [44.9591, -89.6301];
const STYLE = "https://tiles.openfreemap.org/styles/positron";
/** The same style as it stood on Dec 17, 2026, served by this site: used when the host's cannot be read. */
const STYLE_COPY = `${import.meta.env.BASE_URL}basemap-style.json`;
/** A white dash that walks along a stretch where travel is not advised (MapLibre's own recipe). */
const DASHES = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];
const DASH_MS = 110;
const FADE_MS = 400;
const RADAR = "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png";
const RADAR_CREDIT = 'Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>';

const TOUCH = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const REDUCED = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const CAMERA_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3"/></svg>';

// The last hour of radar, oldest first. IEM keeps each five-minute frame under its own layer name.
const RADAR_FRAMES = [
  { layer: "-m50m", label: "50 min ago" },
  { layer: "-m40m", label: "40 min ago" },
  { layer: "-m30m", label: "30 min ago" },
  { layer: "-m20m", label: "20 min ago" },
  { layer: "-m10m", label: "10 min ago" },
  { layer: "", label: "Now" },
];
const FRAME_MS = 550;
const LAST_FRAME_MS = 1600;

interface Town {
  name: string;
  lat: number;
  lon: number;
  /** Forecast snow for the next 24 hours, inches. */
  snow: number | null;
  /** Wausau or the far end of a route: labelled at every zoom. */
  major: boolean;
  areas: string[];
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A town's name as a small plate, with its forecast snow when there is any. */
const townHtml = (town: Town, mine: boolean) => {
  const snowy = town.snow !== null && town.snow >= 0.1;
  const depth = !snowy ? "" : town.snow! >= 6 ? " map-town--heavy" : town.snow! >= 2 ? " map-town--some" : "";
  return (
    `<span class="map-town${mine ? " map-town--mine" : ""}${depth}">${escape(town.name)}` +
    (snowy ? `<b>${snowShort(town.snow!)}</b>` : "") +
    "</span>"
  );
};

// The Weather Prediction Center's winter storm severity index for the next three days, as one
// picture of the region: a fixed box, so every reader asks for the same image.
const BOX = { south: 43.5, west: -92.4, north: 46.7, east: -87.0 };
const BOX_CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [
  [BOX.west, BOX.north],
  [BOX.east, BOX.north],
  [BOX.east, BOX.south],
  [BOX.west, BOX.south],
];
const EARTH = 6378137;
const mercator = (lat: number, lon: number) => ({
  x: (EARTH * lon * Math.PI) / 180,
  y: EARTH * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
});
const IMPACT_URL = (() => {
  const a = mercator(BOX.south, BOX.west);
  const b = mercator(BOX.north, BOX.east);
  const width = 900;
  const height = Math.round((width * (b.y - a.y)) / (b.x - a.x));
  return (
    "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/wpc_wssi/MapServer/export" +
    `?bbox=${a.x},${a.y},${b.x},${b.y}&bboxSR=3857&imageSR=3857&size=${width},${height}` +
    "&layers=show:4&transparent=true&format=png32&f=image"
  );
})();
// The service's own legend colors.
const IMPACT_KEY = [
  { label: "Winter weather area", color: "#d2dfe7" },
  { label: "Minor", color: "#faf5a3" },
  { label: "Moderate", color: "#f7962f" },
  { label: "Major", color: "#e61f26" },
  { label: "Extreme", color: "#7853a1" },
];

// The snow analysis from NOAA's snow center (NOHRSC), once a day: depth on the ground, in the
// same fixed box. Under 0.4 inch draws nothing. Colors and steps are the service's own legend.
const DEPTH_URL = IMPACT_URL.replace("vector/rest/services/outlooks/wpc_wssi", "raster/rest/services/snow/NOHRSC_Snow_Analysis").replace("show:4", "show:3");
const DEPTH_KEY = [
  { label: "Up to 2″", color: "#abc1bf" },
  { label: "2 to 4″", color: "#66c1c4" },
  { label: "4 to 10″", color: "#63a9cb" },
  { label: "10 to 20″", color: "#5079c8" },
  { label: "Over 20″", color: "#3c3fc2" },
];

type Layer = "radar" | "impact" | "depth" | "reports" | "cameras" | "temps" | "roadwork";

const LAYERS: { id: Layer; label: string }[] = [
  { id: "radar", label: "Radar" },
  { id: "impact", label: "Storm impact" },
  { id: "depth", label: "Snow on the ground" },
  { id: "reports", label: "Snow reports" },
  { id: "cameras", label: "Cameras" },
  { id: "temps", label: "Temperatures" },
  { id: "roadwork", label: "Roadwork" },
];

/** Weather Service alerts by weight: a warning outranks a watch, which outranks an advisory. */
const TIERS = ["warning", "watch", "advisory"] as const;
type AlertTier = (typeof TIERS)[number];
export const alertTier = (event: string): AlertTier => (/Warning$/.test(event) ? "warning" : /Watch$/.test(event) ? "watch" : "advisory");
// A wash under the highways, never strong enough to compete with their condition colors.
const ALERT_FILL: Record<AlertTier, { color: string; opacity: number }> = {
  warning: { color: "#b3261e", opacity: 0.2 },
  watch: { color: "#b26a00", opacity: 0.2 },
  advisory: { color: "#b26a00", opacity: 0.1 },
};

interface Props {
  data: Conditions;
  areaId: string;
  /** A route card under the pointer: drawn bolder, without moving the map. */
  hoverId: string | null;
  now: number;
  onCamera: (id: number) => void;
  onSelect: (areaId: string) => void;
  /** A planned trip: its stretches are lit in place of the selected area's. */
  trip: { label: string; ids: number[] } | null;
  onClearTrip: () => void;
}

/** The camera's current picture, fetched only when its pin is pointed at. */
function CameraPeek({ camera, stamp }: { camera: Camera; stamp: number }) {
  const [offline, setOffline] = useState(false);
  return (
    <span className="peek">
      {offline ? (
        <span className="peek__off">Camera offline</span>
      ) : (
        <img
          src={`${camera.imageUrl}?t=${stamp}`}
          alt=""
          width={176}
          height={130}
          // A camera that is down answers with a large "not available" card.
          onLoad={(event) => setOffline(event.currentTarget.naturalWidth >= 1000)}
          onError={() => setOffline(true)}
        />
      )}
      <span className="peek__name">{camera.location}</span>
      <span className="peek__hint">Click for live video</span>
    </span>
  );
}

/**
 * Beside the cards the map is `position: sticky`. Embedded in an article the frame is
 * full height and never scrolls, so sticky has nothing to stick to; embed.js reports
 * where the frame sits in the reader's window and the map is moved to match.
 */
function usePinned(cell: RefObject<HTMLDivElement | null>, inner: RefObject<HTMLElement | null>) {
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

/** The routes that use a stretch, as buttons in its popup: the map picks a card too. */
function RouteLinks({ routes, onSelect }: { routes: Area[]; onSelect: (id: string) => void }) {
  if (routes.length === 0) return null;
  return (
    <div className="popup__routes">
      <p>{routes.length === 1 ? "On the route" : "On the routes"}</p>
      {routes.map((route) => (
        <button key={route.id} type="button" onClick={() => onSelect(route.id)}>
          {route.label}
        </button>
      ))}
    </div>
  );
}

/** A pin on the map: plain HTML, so the page's own styles dress it. */
interface Pin {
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
function declutter(pins: Pin[], zoom: number): Pin[] {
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

/** What a popup or a hover tip shows, and where. */
interface Bubble {
  at: [number, number];
  node: ReactNode;
  offset?: number;
}

const lngLat = (points: LatLon[]) => points.map(([lat, lon]) => [lon, lat]);
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
/** Cameras closer than this on screen share one pin until the reader zooms in. */
const CLUSTER_PX = 34;
const CLUSTER_BELOW_ZOOM = 11;
const worldPx = (lat: number, lon: number, zoom: number) => {
  const scale = 256 * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
};

export function RoadMap({ data, areaId, hoverId, now, onCamera, onSelect, trip, onClearTrip }: Props) {
  const cell = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  usePinned(cell, inner);
  const [map, setMap] = useState<GLMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(9);
  /** The reader has moved the map off the route it was framed on. */
  const [moved, setMoved] = useState(false);
  const [popup, setPopup] = useState<Bubble | null>(null);
  const [tip, setTip] = useState<Bubble | null>(null);
  const [popupBox] = useState(() => document.createElement("div"));
  const [tipBox] = useState(() => document.createElement("div"));
  /** The pin a popup was opened from with the keyboard: focus returns to it on close. */
  const opener = useRef<HTMLElement | null>(null);
  const keyboard = useRef(false);

  // Radar loop: null shows the live frame only; a number is the frame on screen while playing.
  const [frame, setFrame] = useState<number | null>(null);
  useEffect(() => {
    if (frame === null) return;
    const last = frame === RADAR_FRAMES.length - 1;
    const timer = setTimeout(() => setFrame(last ? 0 : frame + 1), last ? LAST_FRAME_MS : FRAME_MS);
    return () => clearTimeout(timer);
  }, [frame]);

  // Full screen is a fixed overlay. Embedded, the frame is as tall as the article, so
  // an overlay would be too: there the button opens the page itself, on the map.
  const embedded = window.parent !== window;
  const [full, setFull] = useState(() => !embedded && new URLSearchParams(window.location.search).has("map"));
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [full]);

  // Every town a route stops at, once, with the snow it expects.
  const towns = useMemo(() => {
    const seen = new Map<string, Town>();
    for (const area of data.areas) {
      const stops = area.strip?.stops ?? [];
      stops.forEach((stop, index) => {
        if (typeof stop.lat !== "number") return; // data from before towns carried a position
        const end = index === 0 || index === stops.length - 1;
        const town = seen.get(stop.name);
        if (town) {
          town.major ||= end;
          town.areas.push(area.id);
        } else {
          seen.set(stop.name, { name: stop.name, lat: stop.lat, lon: stop.lon, snow: stop.forecast?.snow ?? null, major: end, areas: [area.id] });
        }
      });
    }
    return [...seen.values()];
  }, [data.areas]);

  const [layers, setLayers] = useState<Record<Layer, boolean>>({
    // Radar starts on when there is something to see.
    radar: data.alerts.length > 0 || (data.outlook?.[0]?.snow ?? 0) > 0,
    impact: false,
    depth: false,
    reports: true,
    cameras: true,
    temps: true,
    roadwork: false,
  });
  const reports = data.snowReports ?? [];
  const inArea = (item: { areas: string[] }) => item.areas.includes(areaId);
  const dim = (item: { areas: string[] }) => (inArea(item) ? 1 : 0.28);
  // Which highway stretches are lit: the planned trip's when there is one, else the selected area's.
  const tripKey = trip ? trip.ids.join() : "";
  const tripIds = useMemo(() => (tripKey ? new Set(tripKey.split(",").map(Number)) : null), [tripKey]);
  // The last day of reports for what is lit, and the run the map is showing (null: now).
  const past = useMemo(
    () => frames(data.history, data.segments, (segment) => (tripIds ? tripIds.has(segment.id) : segment.areas.includes(areaId))),
    [data.history, data.segments, areaId, tripIds],
  );
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const replay = past && replayAt !== null ? nearest(past, replayAt) : null;
  // Only the lit geometry: a refresh that changes nothing must not move the map.
  const areaPoints = useMemo(
    () => data.segments.filter((s) => (tripIds ? tripIds.has(s.id) : s.areas.includes(areaId))).flatMap((s) => (tripIds ? s.lines : shapeFor(s, areaId)).flat()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [areaId, tripKey, data.segments.length],
  );
  const segments = useMemo(
    () => data.segments.map((segment) => (replay ? { ...segment, condition: conditionOf(replay.ranks[String(segment.id)]) } : segment)),
    [data.segments, replay],
  );
  // Counties under a Weather Service alert, by the most serious kind in force there.
  const alerted = useMemo(() => {
    const worst = new Map<string, AlertTier>();
    for (const alert of data.alerts) {
      const tier = alertTier(alert.event);
      for (const county of alert.counties) {
        if (!worst.has(county) || TIERS.indexOf(tier) < TIERS.indexOf(worst.get(county)!)) worst.set(county, tier);
      }
    }
    return worst;
  }, [data.alerts]);
  const tiersShown = TIERS.filter((tier) => [...alerted.values()].includes(tier));
  const available: Record<Layer, boolean> = {
    radar: true,
    // Offered when the index or an alert says there is a storm to draw.
    impact: data.impact.length > 0 || data.alerts.length > 0,
    depth: data.inSeason,
    reports: reports.length > 0,
    cameras: data.cameras.length > 0,
    temps: data.stations.length > 0,
    roadwork: data.events.some((e) => !isUrgent(e)),
  };

  // What the map's own handlers need, as it stands on the latest render.
  const latest = useRef({ segments, data, areaId, now, onSelect });
  latest.current = { segments, data, areaId, now, onSelect };

  // --- The map itself, made once -------------------------------------------------
  useEffect(() => {
    let made: GLMap | null = null;
    let off = false;
    const sawKey = () => (keyboard.current = true);
    const sawPointer = () => (keyboard.current = false);
    window.addEventListener("keydown", sawKey, true);
    window.addEventListener("pointerdown", sawPointer, true);
    (async () => {
      // Without the base map's style the highways still draw, on plain paper.
      const read = (url: string) =>
        fetch(url, { signal: AbortSignal.timeout(5000) }).then((reply) => (reply.ok ? reply.json() : Promise.reject(new Error(String(reply.status)))));
      const style: StyleSpecification = await read(STYLE)
        .catch(() => read(STYLE_COPY))
        .then((json) => restyle(json, towns.map((town) => town.name)) as StyleSpecification)
        .catch(() => ({ version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#f3eee3" } }] }) as StyleSpecification);
      if (off || !box.current) return;
      try {
        made = new maplibregl.Map({
          container: box.current,
          style,
          center: [WAUSAU[1], WAUSAU[0]],
          zoom: 8,
          minZoom: 5,
          maxZoom: 15,
          dragRotate: false,
          pitchWithRotate: false,
          maxPitch: 0,
          // One finger (or the wheel) scrolls the page; two fingers (or Ctrl and the wheel) move
          // the map, so it can never trap a reader halfway down the article.
          cooperativeGestures: !full,
          attributionControl: false,
        });
      } catch {
        setFailed(true); // no WebGL
        return;
      }
      const gl = made;
      // The credits fold behind an "i" so they never cover the map's own buttons; a tap opens them.
      const credits = new maplibregl.AttributionControl({ compact: true });
      gl.addControl(credits, "bottom-right");
      // (MapLibre opens them whenever a layer's credit changes; the stylesheet keeps them folded
      // until they are pointed at or focused.)
      gl.touchZoomRotate.disableRotation();
      gl.keyboard.disableRotation();
      gl.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
      // A frame on another site may not ask where the reader is.
      if (!embedded) gl.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }), "top-left");
      gl.on("zoomend", () => setZoom(gl.getZoom()));
      // Our own framing carries `fit`; a change of the map's size carries `keep`; anything else is the reader's.
      gl.on("moveend", (event) => {
        const ours = event as { fit?: boolean; keep?: boolean };
        if (ours.fit) setMoved(false);
        else if (!ours.keep) setMoved(true);
      });
      gl.on("load", () => {
        if (off) return;
        // Everything of ours goes under the base map's labels, so names and shields stay readable.
        const labels = gl.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
        gl.addSource("counties", { type: "geojson", data: EMPTY });
        gl.addLayer({ id: "counties-fill", type: "fill", source: "counties", paint: { "fill-color": ["get", "fill"], "fill-opacity": ["get", "wash"] } }, labels);
        gl.addLayer(
          {
            id: "counties-line",
            type: "line",
            source: "counties",
            filter: ["!=", ["get", "name"], "Marathon"],
            paint: { "line-color": "#16302c", "line-opacity": 0.32, "line-width": 1, "line-dasharray": [3, 5] },
          },
          labels,
        );
        gl.addLayer(
          {
            id: "counties-home",
            type: "line",
            source: "counties",
            filter: ["==", ["get", "name"], "Marathon"],
            paint: { "line-color": "#16302c", "line-opacity": 0.5, "line-width": 2 },
          },
          labels,
        );
        const round = { "line-cap": "round", "line-join": "round" } as const;
        for (const source of ["roads", "parts"]) {
          gl.addSource(source, { type: "geojson", data: EMPTY, promoteId: "id" });
          gl.addLayer(
            {
              id: `${source}-casing`,
              type: "line",
              source,
              layout: { ...round, "line-sort-key": ["get", "sort"] },
              paint: {
                "line-color": ["case", ["get", "previewed"], "#16302c", "#ffffff"],
                "line-width": ["case", ["get", "previewed"], 11, 9],
                "line-opacity": ["case", ["get", "previewed"], 0.9, ["get", "lit"], 0.95, 0.35],
              },
            },
            labels,
          );
          gl.addLayer(
            {
              id: source,
              type: "line",
              source,
              layout: { ...round, "line-sort-key": ["get", "sort"] },
              paint: {
                "line-color": ["get", "color"],
                "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 8, 5],
                "line-opacity": ["case", ["any", ["get", "previewed"], ["get", "lit"]], 1, 0.28],
              },
            },
            labels,
          );
        }
        // The colors a replay frame has just left, fading out over the new ones.
        gl.addSource("fade", { type: "geojson", data: EMPTY });
        gl.addLayer(
          { id: "roads-fade", type: "line", source: "fade", layout: round, paint: { "line-color": ["get", "color"], "line-width": 5, "line-opacity": 0 } },
          labels,
        );
        gl.addLayer(
          {
            id: "roads-alert",
            type: "line",
            source: "roads",
            filter: ["get", "alert"],
            layout: { "line-join": "round" },
            paint: { "line-color": "#ffffff", "line-width": 2, "line-opacity": ["case", ["get", "lit"], 0.9, 0.3], "line-dasharray": DASHES[0]! },
          },
          labels,
        );
        // A wide, all but invisible line over each stretch: an easier target than five pixels.
        gl.addLayer({ id: "roads-hit", type: "line", source: "roads", layout: round, paint: { "line-color": "#000", "line-opacity": 0.01, "line-width": 18 } });

        let hovered: number | null = null;
        const unhover = () => {
          if (hovered !== null) gl.setFeatureState({ source: "roads", id: hovered }, { hover: false });
          hovered = null;
          gl.getCanvas().style.cursor = "";
          setTip(null);
        };
        gl.on("mousemove", "roads-hit", (event) => {
          if (TOUCH) return;
          const id = event.features?.[0]?.id as number | undefined;
          const segment = latest.current.segments.find((s) => s.id === id);
          if (!segment) return;
          if (hovered !== segment.id) {
            unhover();
            hovered = segment.id;
            gl.setFeatureState({ source: "roads", id: hovered }, { hover: true });
          }
          gl.getCanvas().style.cursor = "pointer";
          setTip({
            at: [event.lngLat.lng, event.lngLat.lat],
            node: (
              <span className="road-tip">
                <strong>{segment.roadway}</strong>
                <span className="swatch" style={{ background: CONDITION_COLOR[segment.condition] }} />
                {segment.condition}
              </span>
            ),
          });
        });
        gl.on("mouseleave", "roads-hit", unhover);
        // A click on bare map closes the popup; one on a stretch replaces it (the handler below runs after).
        gl.on("click", () => setPopup(null));
        gl.on("click", "roads-hit", (event) => {
          const id = event.features?.[0]?.id as number | undefined;
          const { segments: all, data: d, areaId: picked, now: at, onSelect: select } = latest.current;
          const segment = all.find((s) => s.id === id);
          if (!segment) return;
          const routes = d.areas.filter((a) => a.strip !== null && a.id !== picked && segment.areas.includes(a.id));
          opener.current = null;
          setTip(null);
          setPopup({
            at: [event.lngLat.lng, event.lngLat.lat],
            node: (
              <>
                <p className="popup__title">{segment.roadway}</p>
                <p>{segment.location.replace(/\s*\(Driving\)\s*$/i, "")}</p>
                <p>
                  <span className="swatch" style={{ background: CONDITION_COLOR[segment.condition] }} /> <strong>{segment.condition}</strong> · surface{" "}
                  {segment.surface.toLowerCase()}
                </p>
                <p className="mono popup__time">Reported {ago(segment.updated, at)}</p>
                <RouteLinks
                  routes={routes}
                  onSelect={(route) => {
                    setPopup(null);
                    select(route);
                  }}
                />
              </>
            ),
          });
        });
        setMap(gl);
      });
    })();
    return () => {
      off = true;
      window.removeEventListener("keydown", sawKey, true);
      window.removeEventListener("pointerdown", sawPointer, true);
      made?.remove();
      setMap(null);
    };
    // Made once: what changes afterwards is pushed into the map by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Frames what is lit; called again when the map changes shape. */
  const refit = useRef<(duration: number) => void>(() => {});
  // The map changes shape when the layout does (beside the cards, under them, full screen).
  useEffect(() => {
    if (!map) return;
    let width = map.getContainer().offsetWidth;
    let height = map.getContainer().offsetHeight;
    const observer = new ResizeObserver(() => {
      map.resize({ keep: true });
      const box = map.getContainer();
      // A real change of shape (not a scrollbar coming or going): frame the route again.
      if (Math.abs(box.offsetWidth - width) > 40 || Math.abs(box.offsetHeight - height) > 40) refit.current(0);
      width = box.offsetWidth;
      height = box.offsetHeight;
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  // Full screen there is no page behind the map to scroll, so one finger may move it.
  useEffect(() => {
    if (!map) return;
    if (full) map.cooperativeGestures.disable();
    else map.cooperativeGestures.enable();
  }, [map, full]);

  // --- Counties, washed where a Weather Service alert is in force ------------------
  useEffect(() => {
    if (!map) return;
    const features = COUNTIES.features.map((feature) => {
      const tier = alerted.get(feature.properties.name);
      const home = feature.properties.name === "Marathon";
      return {
        ...feature,
        properties: {
          name: feature.properties.name,
          fill: tier ? ALERT_FILL[tier].color : "#3a867c",
          wash: tier ? ALERT_FILL[tier].opacity : home ? 0.07 : 0.035,
        },
      };
    });
    (map.getSource("counties") as GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [map, alerted]);

  /** The color each stretch was last drawn in, and for which area: what the fade starts from. */
  const colors = useRef<{ view: string; of: Map<number, string> }>({ view: "", of: new Map() });
  const fading = useRef<number | undefined>(undefined);
  // --- Highways -----------------------------------------------------------------
  useEffect(() => {
    if (!map) return;
    const lit = (segment: Segment) => (tripIds ? tripIds.has(segment.id) : segment.areas.includes(areaId));
    // A route that leaves a stretch part-way lights only the part it drives.
    const partly = (segment: Segment) => !tripIds && segment.areas.includes(areaId) && Boolean(segment.parts?.[areaId]);
    const previewed = (segment: Segment) => hoverId !== null && hoverId !== areaId && segment.areas.includes(hoverId);
    const feature = (segment: Segment, lines: LatLon[][], on: boolean, bold: boolean): Feature => ({
      type: "Feature",
      geometry: { type: "MultiLineString", coordinates: lines.map(lngLat) },
      properties: {
        id: segment.id,
        color: CONDITION_COLOR[segment.condition],
        lit: on,
        previewed: bold,
        alert: segment.condition === "Travel Not Advised",
        // The worst conditions are drawn last, on top where stretches overlap.
        sort: -CONDITION_ORDER.indexOf(segment.condition),
      },
    });
    (map.getSource("roads") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: segments.map((segment) => feature(segment, segment.lines, lit(segment) && !partly(segment), previewed(segment))),
    });
    (map.getSource("parts") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: segments.filter(partly).map((segment) => feature(segment, shapeFor(segment, areaId), true, false)),
    });

    // A lit stretch that has just changed color (the replay moved, or a new report came in)
    // keeps its old color on top for a moment, fading out.
    const view = `${areaId}|${tripKey}`;
    const before = colors.current;
    const changed =
      REDUCED || before.view !== view
        ? []
        : segments.filter((segment) => lit(segment) && before.of.has(segment.id) && before.of.get(segment.id) !== CONDITION_COLOR[segment.condition]);
    if (changed.length > 0) {
      (map.getSource("fade") as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: changed.map((segment) => ({
          type: "Feature",
          geometry: { type: "MultiLineString", coordinates: (partly(segment) ? shapeFor(segment, areaId) : segment.lines).map(lngLat) },
          properties: { color: before.of.get(segment.id) },
        })),
      });
      map.setPaintProperty("roads-fade", "line-opacity-transition", { duration: 0 });
      map.setPaintProperty("roads-fade", "line-opacity", 1);
      clearTimeout(fading.current);
      fading.current = window.setTimeout(() => {
        if (!map.getLayer("roads-fade")) return;
        map.setPaintProperty("roads-fade", "line-opacity-transition", { duration: FADE_MS });
        map.setPaintProperty("roads-fade", "line-opacity", 0);
      }, 40);
    }
    colors.current = { view, of: new Map(segments.map((segment) => [segment.id, CONDITION_COLOR[segment.condition]])) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, segments, areaId, hoverId, tripIds]);

  // Where travel is not advised, a white dash walks along the stretch. Still for readers who ask for less motion.
  const anyAlert = useMemo(() => segments.some((segment) => segment.condition === "Travel Not Advised"), [segments]);
  useEffect(() => {
    if (!map || !anyAlert || REDUCED) return;
    let step = 0;
    const timer = setInterval(() => {
      if (document.hidden || !map.getLayer("roads-alert")) return;
      step = (step + 1) % DASHES.length;
      map.setPaintProperty("roads-alert", "line-dasharray", DASHES[step]!);
    }, DASH_MS);
    return () => clearInterval(timer);
  }, [map, anyAlert]);

  // --- Radar and the two Weather Service pictures ---------------------------------
  const drawn = useRef(new Map<string, string>());
  useEffect(() => {
    if (!map) return;
    const stamp = data.generatedAt;
    const radar = (suffix: string) => ({
      type: "raster" as const,
      tiles: [`${RADAR.replace("900913", `900913${suffix}`)}?t=${stamp}`],
      tileSize: 256,
      attribution: RADAR_CREDIT,
    });
    const picture = (url: string) => ({ type: "image" as const, url, coordinates: BOX_CORNERS });
    const wanted: Record<string, { source: Parameters<GLMap["addSource"]>[1]; opacity: number } | null> = {
      // A new picture each hour at most: the index is issued a few times a day.
      impact: layers.impact && available.impact ? { source: picture(`${IMPACT_URL}&t=${Math.floor(stamp / 3600)}`), opacity: 0.55 } : null,
      // The analysis is made once a day.
      depth: layers.depth && available.depth ? { source: picture(`${DEPTH_URL}&t=${Math.floor(stamp / (6 * 3600))}`), opacity: 0.6 } : null,
      "radar-live": layers.radar && frame === null ? { source: radar(""), opacity: 0.6 } : null,
    };
    // All six frames stay loaded while playing; only one is visible at a time.
    RADAR_FRAMES.forEach((item, index) => {
      wanted[`radar-${index}`] = layers.radar && frame !== null ? { source: radar(item.layer), opacity: index === frame ? 0.6 : 0 } : null;
    });
    for (const [id, want] of Object.entries(wanted)) {
      const key = want ? JSON.stringify(want.source) : "";
      if ((drawn.current.get(id) ?? "") !== key) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
        drawn.current.delete(id);
        if (want) {
          map.addSource(id, want.source);
          map.addLayer(
            { id, type: "raster", source: id, paint: { "raster-opacity": want.opacity, "raster-fade-duration": 0, "raster-opacity-transition": { duration: id.startsWith("radar-") && id !== "radar-live" && !REDUCED ? 300 : 0 } } },
            "counties-fill",
          );
          drawn.current.set(id, key);
        }
      } else if (want) {
        map.setPaintProperty(id, "raster-opacity", want.opacity);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, layers.radar, layers.impact, layers.depth, available.impact, available.depth, frame, data.generatedAt]);
  useEffect(() => {
    const record = drawn.current;
    return () => record.clear();
  }, [map]);

  // --- Fit the map to what is lit --------------------------------------------------
  useEffect(() => {
    if (!map || areaPoints.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const [lat, lon] of areaPoints) bounds.extend([lon, lat]);
    refit.current = (duration) => {
      map.resize({ keep: true });
      // Room for the town plates at the ends of a route, and for the buttons along the bottom.
      map.fitBounds(bounds, { padding: { top: 46, bottom: 64, left: 40, right: 40 }, maxZoom: 12, duration }, { fit: true });
    };
    refit.current(REDUCED ? 0 : 800);
  }, [map, areaPoints]);

  // --- Pins -----------------------------------------------------------------------
  const halfZoom = Math.round(zoom * 2) / 2;
  const pins = useMemo<Pin[]>(() => {
    const list: Pin[] = [];
    const open =
      (at: [number, number], node: ReactNode, offset = 14) =>
      (el: HTMLElement) => {
        opener.current = keyboard.current ? el : null;
        setTip(null);
        setPopup({ at, node, offset });
      };
    const routed = data.areas.find((a) => a.id === areaId)?.strip != null;
    for (const town of towns) {
      if (!(town.major || halfZoom >= 9 || town.areas.includes(areaId))) continue;
      const mine = town.areas.includes(areaId) || !routed;
      const snowy = town.snow !== null && town.snow >= 0.1;
      list.push({
        key: `t${town.name}`,
        className: "town-anchor",
        html: townHtml(town, mine),
        lat: town.lat,
        lon: town.lon,
        size: [0, 0],
        z: 1,
        rank: town.areas.includes(areaId) ? 90 : town.major ? 60 : 45,
        // The picked route's own towns always show, even beside a crash pin.
        keep: routed && town.areas.includes(areaId),
        // The plate's size is not known until it is drawn: near enough from the length of the name.
        box: [town.name.length * 6.6 + 16 + (snowy ? 36 : 0), 20],
        lift: -17,
        plate: true,
      });
    }
    if (layers.roadwork) {
      for (const event of data.events.filter((e) => !isUrgent(e))) {
        list.push({
          key: `r${event.id}`,
          className: "pin pin--routine",
          html: "",
          lat: event.lat,
          lon: event.lon,
          size: [14, 14],
          opacity: dim(event),
          z: 3,
          rank: 10,
          label: `Roadwork: ${event.roadway}`,
          onClick: open(
            [event.lon, event.lat],
            <>
              <p className="popup__title" style={{ color: ROUTINE_COLOR }}>
                {eventLabel(event, now)}
              </p>
              <p>{event.description}</p>
            </>,
          ),
        });
      }
    }
    if (layers.reports) {
      for (const report of reports) {
        list.push({
          key: `s${report.lat},${report.lon}`,
          className: "pin pin--snow",
          html: `${report.inches}″`,
          lat: report.lat,
          lon: report.lon,
          size: [40, 20],
          // Hung just under its point, so a report at a town sits below the town's plate, not behind it.
          offset: [0, 23],
          z: 2,
          rank: 40,
          label: `${report.inches} inches of snow measured, ${report.place}`,
          onClick: open(
            [report.lon, report.lat],
            <>
              <p className="popup__title">{report.inches}″ of snow measured</p>
              <p>
                {report.place}
                {report.county && `, ${report.county} County`}
              </p>
              <p>Reported to the National Weather Service{report.source && ` by: ${report.source.toLowerCase() === "public" ? "the public" : report.source}`}</p>
              <p className="mono popup__time">Measured {ago(report.at, now)}</p>
            </>,
          ),
        });
      }
    }
    if (layers.temps) {
      for (const station of data.stations) {
        list.push({
          key: `w${station.id}`,
          className: "pin pin--temp",
          html: `${station.temp}°`,
          lat: station.lat,
          lon: station.lon,
          size: [34, 20],
          opacity: dim(station),
          z: 3,
          rank: inArea(station) ? 35 : 30,
          label: `Roadside sensor, ${station.temp} degrees: ${station.name}`,
          onClick: open(
            [station.lon, station.lat],
            <>
              <p className="popup__title">{station.temp}°F</p>
              <p>Roadside sensor: {station.name}</p>
              {station.surface && <p>Pavement sensor reads: {station.surface.toLowerCase()}</p>}
              {station.vis !== null && <p>Visibility: {station.vis >= 10 ? "10+" : station.vis.toFixed(1)} mi</p>}
              <p className="mono popup__time">Observed {ago(station.observed, now)}</p>
            </>,
          ),
        });
      }
    }
    for (const sign of data.signs) {
      list.push({
        key: `b${sign.id}`,
        className: "pin pin--sign",
        html: "",
        lat: sign.lat,
        lon: sign.lon,
        size: [16, 16],
        opacity: dim(sign),
        z: 3,
        rank: inArea(sign) ? 25 : 20,
        label: `Message board: ${sign.name}`,
        onClick: open(
          [sign.lon, sign.lat],
          <>
            <p className="popup__title">Message board: {sign.name}</p>
            <div className="sign__board sign__board--popup">
              {sign.pages.map((page, index) => (
                <p key={index} className="sign__page">
                  {page.map((line, i) => (
                    <span key={i}>{line}</span>
                  ))}
                </p>
              ))}
            </div>
          </>,
        ),
      });
    }
    if (layers.cameras) {
      // Zoomed out, cameras that would sit on top of each other share one pin with their count.
      const groups = new Map<string, Camera[]>();
      for (const camera of data.cameras) {
        const px = worldPx(camera.lat, camera.lon, halfZoom);
        const key = halfZoom < CLUSTER_BELOW_ZOOM ? `${Math.floor(px.x / CLUSTER_PX)}:${Math.floor(px.y / CLUSTER_PX)}` : String(camera.id);
        groups.set(key, [...(groups.get(key) ?? []), camera]);
      }
      for (const group of groups.values()) {
        const lat = group.reduce((sum, c) => sum + c.lat, 0) / group.length;
        const lon = group.reduce((sum, c) => sum + c.lon, 0) / group.length;
        const camera = group[0]!;
        if (group.length === 1) {
          list.push({
            key: `c${camera.id}`,
            className: "pin pin--camera",
            html: CAMERA_SVG,
            lat,
            lon,
            size: [24, 24],
            opacity: dim(camera),
            z: 4,
            rank: inArea(camera) ? 55 : 50,
            camera: true,
            label: `Camera: ${camera.location}`,
            onClick: () => {
              setTip(null);
              onCamera(camera.id);
            },
            onEnter: () => setTip({ at: [lon, lat], node: <CameraPeek camera={camera} stamp={data.generatedAt} />, offset: 16 }),
            onLeave: () => setTip(null),
          });
        } else {
          list.push({
            key: `g${group.map((c) => c.id).join("-")}`,
            className: "pin pin--camera pin--cluster",
            html: String(group.length),
            lat,
            lon,
            size: [28, 28],
            opacity: group.some(inArea) ? 1 : 0.28,
            z: 4,
            rank: group.some(inArea) ? 56 : 51,
            camera: true,
            label: `${group.length} cameras here: zoom in`,
            onClick: () => map?.easeTo({ center: [lon, lat], zoom: Math.min(halfZoom + 2, CLUSTER_BELOW_ZOOM + 0.5), duration: REDUCED ? 0 : 500 }),
          });
        }
      }
    }
    for (const event of data.events.filter(isUrgent)) {
      list.push({
        key: `e${event.id}`,
        className: "pin pin--urgent",
        html: "!",
        lat: event.lat,
        lon: event.lon,
        size: [26, 26],
        opacity: dim(event),
        z: 6,
        rank: 100,
        keep: true,
        label: eventLabel(event, now),
        onClick: open(
          [event.lon, event.lat],
          <>
            <p className="popup__title" style={{ color: URGENT_COLOR }}>
              {eventLabel(event, now)}
            </p>
            <p>{event.description}</p>
            <p className="mono popup__time">Updated {ago(event.updated, now)}</p>
          </>,
          18,
        ),
      });
    }
    return declutter(list, halfZoom);
    // `now` moves every minute and would rebuild every pin: a popup reads it when its pin is built.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, data, towns, layers, areaId, halfZoom]);

  useEffect(() => {
    if (!map) return;
    const made = pins.map((pin) => {
      const el = document.createElement("div");
      el.className = pin.className;
      el.innerHTML = pin.html;
      if (pin.size) {
        el.style.width = `${pin.size[0]}px`;
        el.style.height = `${pin.size[1]}px`;
      }
      if (pin.onClick) {
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        if (pin.label) el.setAttribute("aria-label", pin.label);
        el.style.cursor = "pointer";
        el.addEventListener("click", (event) => {
          event.stopPropagation();
          pin.onClick!(el);
        });
        el.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          pin.onClick!(el);
        });
      } else {
        el.style.pointerEvents = "none";
      }
      if (pin.onEnter && !TOUCH) {
        el.addEventListener("mouseenter", pin.onEnter);
        el.addEventListener("focus", pin.onEnter);
      }
      if (pin.onLeave) {
        el.addEventListener("mouseleave", pin.onLeave);
        el.addEventListener("blur", pin.onLeave);
      }
      const marker = new maplibregl.Marker({ element: el, offset: pin.offset, opacity: String(pin.opacity ?? 1) }).setLngLat([pin.lon, pin.lat]).addTo(map);
      // After addTo: MapLibre leaves z-index alone, so the stacking is ours to set.
      el.style.zIndex = String(pin.z ?? 0);
      return marker;
    });
    return () => made.forEach((marker) => marker.remove());
  }, [map, pins]);

  // --- Popup and hover tip: one of each, filled by React ---------------------------
  const bubbles = useRef<{ popup: maplibregl.Popup; tip: maplibregl.Popup } | null>(null);
  useEffect(() => {
    if (!map) return;
    const made = {
      // Closing on a click elsewhere is done by hand (see the map's click handler): MapLibre's own
      // would also close a popup the same click has just opened on another stretch.
      popup: new maplibregl.Popup({ maxWidth: "280px", focusAfterOpen: false, closeOnClick: false }).setDOMContent(popupBox),
      tip: new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: "tip-pop", maxWidth: "none", focusAfterOpen: false }).setDOMContent(tipBox),
    };
    made.popup.on("close", () => {
      setPopup(null);
      opener.current?.focus();
      opener.current = null;
    });
    bubbles.current = made;
    return () => {
      made.popup.remove();
      made.tip.remove();
      bubbles.current = null;
    };
  }, [map, popupBox, tipBox]);
  useEffect(() => {
    const shown = bubbles.current?.popup;
    if (!map || !shown) return;
    if (!popup) {
      shown.remove();
      return;
    }
    shown.setOffset(popup.offset ?? 8).setLngLat(popup.at);
    if (!shown.isOpen()) shown.addTo(map); // adding an open popup would close it first
    // Opened from the keyboard, the popup takes focus so its buttons can be reached.
    if (opener.current) {
      const element = shown.getElement();
      (popupBox.querySelector<HTMLElement>("button, a[href]") ?? element?.querySelector<HTMLElement>(".maplibregl-popup-close-button"))?.focus();
    }
  }, [map, popup, popupBox]);
  useEffect(() => {
    const shown = bubbles.current?.tip;
    if (!map || !shown) return;
    if (!tip) shown.remove();
    else {
      shown.setOffset(tip.offset ?? 12).setLngLat(tip.at);
      if (!shown.isOpen()) shown.addTo(map);
    }
  }, [map, tip]);

  return (
    <div className="explore__map" ref={cell}>
    <section aria-labelledby="map-title" className="section map-section" ref={inner}>
      <div className="section__head">
        <h2 id="map-title">Map</h2>
        <div className="toggles" role="group" aria-label="Map layers">
          {LAYERS.filter((layer) => available[layer.id]).map((layer) => (
            <button
              key={layer.id}
              type="button"
              className="toggle"
              aria-pressed={layers[layer.id]}
              onClick={() => {
                if (layer.id === "radar") setFrame(null);
                track("map_layer", { layer: layer.id, on: layers[layer.id] ? "off" : "on" });
                setLayers((current) => ({ ...current, [layer.id]: !current[layer.id] }));
              }}
            >
              {layer.label}
            </button>
          ))}
        </div>
      </div>
      <div className={full ? "map-frame map-frame--full" : "map-frame"}>
        {failed ? (
          <div className="map map--none" role="note">
            <p>
              <strong>This browser cannot draw the map.</strong> It needs WebGL, which is switched off or missing here. The route cards, the
              stretch-by-stretch lists and the cameras on this page carry the same report.
            </p>
          </div>
        ) : (
          // MapLibre puts its own class on the element it draws in, so that element is not React's to restyle.
          <div className={map ? "map" : "map map--loading"}>
            <div className="map__gl" ref={box} />
          </div>
        )}
        {popup && createPortal(popup.node, popupBox)}
        {tip && createPortal(tip.node, tipBox)}
        {trip && (
          <p className="map-trip">
            <span>Trip: {trip.label}</span>
            <button type="button" onClick={onClearTrip} aria-label="Stop showing the trip on the map">
              Clear
            </button>
          </p>
        )}
        {replay && (
          <p className="map-trip map-trip--past">
            <span>Roads as of {whenExact(replay.t, now)}</span>
            <button type="button" onClick={() => setReplayAt(null)}>
              Back to now
            </button>
          </p>
        )}
        {moved && map && (
          <button
            type="button"
            className="map-reset"
            onClick={() => {
              setMoved(false);
              refit.current(REDUCED ? 0 : 600);
            }}
          >
            Reset view
          </button>
        )}
        {full && (
          <ul className="map-key" aria-label="Road condition colors">
            {[...CONDITION_ORDER].reverse().map((condition) => (
              <li key={condition}>
                <span className="swatch swatch--line" style={{ background: CONDITION_COLOR[condition] }} />
                {condition}
              </li>
            ))}
          </ul>
        )}
        {layers.radar && (
          <button
            type="button"
            className="map-play"
            aria-pressed={frame !== null}
            onClick={() => {
              if (frame === null) track("radar_play");
              setFrame(frame === null ? 0 : null);
            }}
          >
            {frame === null ? (
              "Play the last hour of radar"
            ) : (
              <>
                Radar: <span aria-live="off">{RADAR_FRAMES[frame]!.label}</span> · Stop
              </>
            )}
          </button>
        )}
        {embedded ? (
          <a
            className="map-full"
            href={`${window.location.origin}${window.location.pathname}?map#${areaId}`}
            target="_blank"
            rel="noopener"
            onClick={() => track("map_fullscreen", { how: "new_tab" })}
          >
            Full screen
          </a>
        ) : (
          <button
            type="button"
            className="map-full"
            onClick={() => {
              if (!full) track("map_fullscreen", { how: "overlay" });
              setFull(!full);
            }}
          >
            {full ? "Close" : "Full screen"}
          </button>
        )}
      </div>
      <ul className="legend">
        {[...CONDITION_ORDER].reverse().map((condition) => (
          <li key={condition}>
            <span className="swatch swatch--line" style={{ background: CONDITION_COLOR[condition] }} />
            {condition}
          </li>
        ))}
        <li>
          <span className="pin pin--urgent pin--key">!</span>
          Crash or road closed
        </li>
        {layers.roadwork && (
          <li>
            <span className="pin pin--routine pin--key" />
            Roadwork or scheduled closure
          </li>
        )}
        {layers.reports && reports.length > 0 && (
          <li>
            <span className="pin pin--snow pin--key-wide">4″</span>
            Snow measured, last 2 days
          </li>
        )}
        {layers.impact && available.impact && (
          <li className="legend__scale">
            Storm impact, next 3 days (Weather Prediction Center):
            {IMPACT_KEY.map((item) => (
              <span key={item.label}>
                <span className="swatch swatch--county" style={{ background: item.color }} />
                {item.label}
              </span>
            ))}
          </li>
        )}
        {layers.depth && available.depth && (
          <li className="legend__scale">
            Snow on the ground (NOAA snow analysis):
            {DEPTH_KEY.map((item) => (
              <span key={item.label}>
                <span className="swatch swatch--county" style={{ background: item.color }} />
                {item.label}
              </span>
            ))}
          </li>
        )}
        {tiersShown.map((tier) => (
          <li key={tier}>
            <span className="swatch swatch--county" style={{ background: ALERT_FILL[tier].color, opacity: ALERT_FILL[tier].opacity * 2.4 }} />
            County under a weather {tier}
          </li>
        ))}
      </ul>
      {past && !full && (
        <Replay
          frames={past}
          label={trip ? trip.label : (data.areas.find((a) => a.id === areaId)?.label ?? "")}
          at={replay ? replay.t : null}
          onAt={setReplayAt}
          now={now}
          shares={Boolean(trip)}
        />
      )}
    </section>
    </div>
  );
}
