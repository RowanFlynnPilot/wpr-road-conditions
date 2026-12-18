import L, { type LatLngBoundsExpression } from "leaflet";
import { conditionOf, frames, nearest } from "../replay";
import { Replay } from "./Replay";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { GeoJSON, ImageOverlay, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { COUNTIES } from "../assets/counties";
import { track } from "../analytics";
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
import { shapeFor, type Area, type Camera, type Conditions, type LatLon, type Segment } from "../types";

const WAUSAU: LatLon = [44.9591, -89.6301];
const RADAR = "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png";

// On a touch screen one finger scrolls the page and two move the map, so the
// map can never trap a reader halfway down the article.
const TOUCH = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const REDUCED = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const CAMERA_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4Z"/><circle cx="12" cy="13" r="3"/></svg>';

const icon = (className: string, html: string, size: number) =>
  L.divIcon({ className: `pin ${className}`, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

const ICONS = {
  camera: icon("pin--camera", CAMERA_SVG, 24),
  urgent: icon("pin--urgent", "!", 26),
  routine: icon("pin--routine", "", 14),
  sign: icon("pin--sign", "", 16),
};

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

/** A town's name as a small plate, with its forecast snow when there is any. */
const townIcon = (town: Town, mine: boolean) => {
  const snowy = town.snow !== null && town.snow >= 0.1;
  const depth = !snowy ? "" : town.snow! >= 6 ? " map-town--heavy" : town.snow! >= 2 ? " map-town--some" : "";
  return L.divIcon({
    className: "town-anchor",
    html:
      `<span class="map-town${mine ? " map-town--mine" : ""}${depth}">${town.name}` +
      (snowy ? `<b>${snowShort(town.snow!)}</b>` : "") +
      "</span>",
    iconSize: [0, 0],
  });
};

const tempIcon = (temp: number) =>
  L.divIcon({ className: "pin pin--temp", html: `${temp}°`, iconSize: [34, 20], iconAnchor: [17, 10] });

// Hung just under its point, so a report at a town sits below the town's plate, not behind it.
const reportIcon = (inches: number) =>
  L.divIcon({ className: "pin pin--snow", html: `${inches}″`, iconSize: [40, 20], iconAnchor: [20, -13] });

// The Weather Prediction Center's winter storm severity index for the next three days, as one
// picture of the region: a fixed box, so every reader asks for the same image.
const IMPACT_BOX: [[number, number], [number, number]] = [[43.5, -92.4], [46.7, -87.0]];
const IMPACT_URL = (() => {
  const a = L.CRS.EPSG3857.project(L.latLng(IMPACT_BOX[0]));
  const b = L.CRS.EPSG3857.project(L.latLng(IMPACT_BOX[1]));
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

/** Opened from the keyboard, a popup takes focus so its buttons can be reached; closing hands it back. */
function PopupFocus() {
  const keyboard = useRef(false);
  useEffect(() => {
    const key = () => (keyboard.current = true);
    const pointer = () => (keyboard.current = false);
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", pointer, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", pointer, true);
    };
  }, []);
  useMapEvents({
    popupopen: (event) => {
      if (!keyboard.current) return;
      const box = event.popup.getElement();
      const first = box?.querySelector<HTMLElement>(".leaflet-popup-content button, .leaflet-popup-content a[href]");
      (first ?? box?.querySelector<HTMLElement>(".leaflet-popup-close-button"))?.focus();
    },
    popupclose: (event) => {
      if (!keyboard.current) return;
      const source = (event.popup as L.Popup & { _source?: L.Layer & { getElement?: () => HTMLElement | undefined } })._source;
      source?.getElement?.()?.focus();
    },
  });
  return null;
}

function ZoomWatch({ onZoom }: { onZoom: (zoom: number) => void }) {
  const map = useMapEvents({ zoomend: () => onZoom(map.getZoom()) });
  return null;
}

/** Full screen, a finger may move the map: there is no page behind it to scroll. */
function TouchDrag({ on }: { on: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!TOUCH) return;
    if (on) map.dragging.enable();
    else map.dragging.disable();
  }, [map, on]);
  return null;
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

/** The map changes width when the layout does (beside the cards, or under them). */
function KeepSized() {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/** The routes that use a stretch, as buttons in its popup: the map picks a card too. */
function RouteLinks({ routes, onSelect }: { routes: Area[]; onSelect: (id: string) => void }) {
  const map = useMap();
  if (routes.length === 0) return null;
  return (
    <div className="popup__routes">
      <p>{routes.length === 1 ? "On the route" : "On the routes"}</p>
      {routes.map((route) => (
        <button
          key={route.id}
          type="button"
          onClick={() => {
            map.closePopup();
            onSelect(route.id);
          }}
        >
          {route.label}
        </button>
      ))}
    </div>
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

function FitToArea({ points, full }: { points: LatLon[]; full: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    map.invalidateSize();
    const bounds = points as LatLngBoundsExpression;
    if (REDUCED) map.fitBounds(bounds, { padding: [28, 28] });
    else map.flyToBounds(bounds, { padding: [28, 28], duration: 0.8 });
    // `full`: the frame has just changed shape, so the same route needs fitting again.
  }, [map, points, full]);
  return null;
}

export function RoadMap({ data, areaId, hoverId, now, onCamera, onSelect, trip, onClearTrip }: Props) {
  const cell = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLElement>(null);
  usePinned(cell, inner);
  const previewed = (item: { areas: string[] }) => hoverId !== null && hoverId !== areaId && item.areas.includes(hoverId);
  const routesOf = (item: { areas: string[] }) =>
    data.areas.filter((a) => a.strip !== null && a.id !== areaId && item.areas.includes(a.id));
  const [zoom, setZoom] = useState(9);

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

  // Where the picked route's stretches sit along it (0 at the start), so they can light up in travel order.
  const along = useMemo(() => {
    const strip = data.areas.find((a) => a.id === areaId)?.strip;
    return new Map(strip?.spans.map((span) => [span.id, span.from]) ?? []);
  }, [data.areas, areaId]);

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
          seen.set(stop.name, {
            name: stop.name,
            lat: stop.lat,
            lon: stop.lon,
            snow: stop.forecast?.snow ?? null,
            major: end,
            areas: [area.id],
          });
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
  const lit = (segment: { id: number; areas: string[] }) => (tripIds ? tripIds.has(segment.id) : inArea(segment));
  // The last day of reports for what is lit, and the run the map is showing (null: now).
  const past = useMemo(
    () => frames(data.history, data.segments, (segment) => (tripIds ? tripIds.has(segment.id) : segment.areas.includes(areaId))),
    [data.history, data.segments, areaId, tripIds],
  );
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const replay = past && replayAt !== null ? nearest(past, replayAt) : null;
  const partly = (segment: Segment) => !tripIds && inArea(segment) && Boolean(segment.parts?.[areaId]);
  // Only the lit geometry: a refresh that changes nothing must not move the map.
  const areaPoints = useMemo(
    () => data.segments.filter((s) => (tripIds ? tripIds.has(s.id) : s.areas.includes(areaId))).flatMap((s) => (tripIds ? s.lines : shapeFor(s, areaId)).flat()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [areaId, tripKey, data.segments.length],
  );
  // The last day of reports for the area on screen, and the run the map is showing (null: now).
  // Draw the worst conditions last so they sit on top where segments overlap.
  const segments = useMemo(
    () =>
      data.segments
        .map((segment) => (replay ? { ...segment, condition: conditionOf(replay.ranks[String(segment.id)]) } : segment))
        .sort((a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition)),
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
        <MapContainer
          center={WAUSAU}
          zoom={9}
          scrollWheelZoom={false}
          dragging={!TOUCH}
          zoomSnap={0.25}
          className="map"
        >
          <TileLayer
            className="tiles-base"
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          />
          {layers.impact && available.impact && (
            <ImageOverlay
              // A new picture each hour at most: the index is issued a few times a day.
              url={`${IMPACT_URL}&t=${Math.floor(data.generatedAt / 3600)}`}
              bounds={IMPACT_BOX}
              opacity={0.55}
              className="tiles-impact"
              attribution='Storm impact: <a href="https://www.wpc.ncep.noaa.gov/wwd/wssi/wssi.php">Weather Prediction Center</a>'
            />
          )}
          {layers.depth && available.depth && (
            <ImageOverlay
              // The analysis is made once a day.
              url={`${DEPTH_URL}&t=${Math.floor(data.generatedAt / (6 * 3600))}`}
              bounds={IMPACT_BOX}
              opacity={0.6}
              className="tiles-impact"
              attribution='Snow depth: <a href="https://www.nohrsc.noaa.gov/">NOAA snow analysis</a>'
            />
          )}
          {layers.radar &&
            (frame === null ? (
              <TileLayer
                key={data.generatedAt}
                className="tiles-radar"
                url={`${RADAR}?t=${data.generatedAt}`}
                opacity={0.6}
                attribution='Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>'
              />
            ) : (
              // All six frames stay loaded while playing; only one is visible at a time.
              RADAR_FRAMES.map((item, index) => (
                <TileLayer
                  key={item.layer}
                  className="tiles-radar"
                  url={`${RADAR.replace("900913", `900913${item.layer}`)}?t=${data.generatedAt}`}
                  opacity={index === frame ? 0.6 : 0}
                  attribution='Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>'
                />
              ))
            ))}
          <FitToArea points={areaPoints} full={full} />
          <PopupFocus />
          <KeepSized />
          <ZoomWatch onZoom={setZoom} />
          <TouchDrag on={full} />
          <GeoJSON
            // Leaflet styles a layer once, when it is made: a new key redraws it when the alerts change.
            key={[...alerted].map(([county, tier]) => `${county}:${tier}`).join()}
            data={COUNTIES}
            interactive={false}
            style={(feature) => {
              const name = feature?.properties.name ?? "";
              const tier = alerted.get(name);
              const base =
                name === "Marathon"
                  ? { color: "#16302c", weight: 2, opacity: 0.5, fillColor: "#3a867c", fillOpacity: 0.07 }
                  : { color: "#16302c", weight: 1, opacity: 0.32, dashArray: "3 5", fillColor: "#3a867c", fillOpacity: 0.035 };
              return tier ? { ...base, fillColor: ALERT_FILL[tier].color, fillOpacity: ALERT_FILL[tier].opacity } : base;
            }}
          />

          {segments.map((segment) => (
            <Polyline
              key={`casing${segment.id}`}
              positions={segment.lines}
              interactive={false}
              pathOptions={
                previewed(segment)
                  ? { color: "#16302c", weight: 11, opacity: 0.9 }
                  : { color: "#ffffff", weight: 9, opacity: lit(segment) && !partly(segment) ? 0.95 : 0.35 }
              }
            />
          ))}
          {/* A route that leaves a stretch part-way lights only the part it drives. */}
          {segments.filter(partly).flatMap((segment) => [
            <Polyline
              key={`partcasing${segment.id}:${areaId}`}
              positions={shapeFor(segment, areaId)}
              interactive={false}
              pathOptions={{ color: "#ffffff", weight: 9, opacity: 0.95 }}
            />,
            <Polyline
              key={`part${segment.id}:${areaId}`}
              positions={shapeFor(segment, areaId)}
              interactive={false}
              pathOptions={{ color: CONDITION_COLOR[segment.condition], weight: 5, opacity: 1 }}
            />,
          ])}
          {segments.map((segment) => {
            const at = along.get(segment.id);
            return (
            <Polyline
              // A picked route's stretches are redrawn so they can light up in order from its start.
              key={at === undefined ? segment.id : `${segment.id}:${areaId}`}
              positions={segment.lines}
              // Leaflet reads a class only when the line is created, so it is a prop of its own:
              // `pathOptions` is applied afterwards, as a style.
              className={at === undefined ? undefined : "seg-sweep"}
              pathOptions={{
                color: CONDITION_COLOR[segment.condition],
                weight: 5,
                opacity: previewed(segment) || (lit(segment) && !partly(segment)) ? 1 : 0.28,
              }}
              eventHandlers={{
                add: (e) => {
                  const path = (e.target as L.Polyline).getElement() as SVGElement | null;
                  if (path && at !== undefined) path.style.animationDelay = `${Math.round(250 + at * 900)}ms`;
                },
                mouseover: (e) => (e.target as L.Polyline).setStyle({ weight: 8 }),
                mouseout: (e) => (e.target as L.Polyline).setStyle({ weight: 5 }),
              }}
            >
              {!TOUCH && (
                <Tooltip sticky direction="top" offset={[0, -8]} className="road-tip">
                  <strong>{segment.roadway}</strong>
                  <span className="swatch" style={{ background: CONDITION_COLOR[segment.condition] }} />
                  {segment.condition}
                </Tooltip>
              )}
              <Popup>
                <p className="popup__title">{segment.roadway}</p>
                <p>{segment.location.replace(/\s*\(Driving\)\s*$/i, "")}</p>
                <p>
                  <span className="swatch" style={{ background: CONDITION_COLOR[segment.condition] }} />{" "}
                  <strong>{segment.condition}</strong> · surface {segment.surface.toLowerCase()}
                </p>
                <p className="mono popup__time">Reported {ago(segment.updated, now)}</p>
                <RouteLinks routes={routesOf(segment)} onSelect={onSelect} />
              </Popup>
            </Polyline>
            );
          })}

          {towns
            .filter((town) => town.major || zoom >= 9 || town.areas.includes(areaId))
            .map((town) => {
              const mine = town.areas.includes(areaId) || data.areas.find((a) => a.id === areaId)?.strip == null;
              return (
                <Marker
                  key={`${town.name}:${mine}:${town.snow}`}
                  position={[town.lat, town.lon]}
                  icon={townIcon(town, mine)}
                  interactive={false}
                  keyboard={false}
                  zIndexOffset={-200}
                />
              );
            })}

          {layers.roadwork &&
            data.events
              .filter((e) => !isUrgent(e))
              .map((event) => (
                <Marker key={`r${event.id}`} position={[event.lat, event.lon]} icon={ICONS.routine} opacity={dim(event)}>
                  <Popup>
                    <p className="popup__title" style={{ color: ROUTINE_COLOR }}>
                      {eventLabel(event, now)}
                    </p>
                    <p>{event.description}</p>
                  </Popup>
                </Marker>
              ))}
          {layers.reports &&
            reports.map((report) => (
              <Marker key={`${report.lat},${report.lon}`} position={[report.lat, report.lon]} icon={reportIcon(report.inches)} zIndexOffset={-100}>
                <Popup>
                  <p className="popup__title">{report.inches}″ of snow measured</p>
                  <p>
                    {report.place}
                    {report.county && `, ${report.county} County`}
                  </p>
                  <p>Reported to the National Weather Service{report.source && ` by: ${report.source.toLowerCase() === "public" ? "the public" : report.source}`}</p>
                  <p className="mono popup__time">Measured {ago(report.at, now)}</p>
                </Popup>
              </Marker>
            ))}
          {layers.temps &&
            data.stations.map((station) => (
              <Marker key={station.id} position={[station.lat, station.lon]} icon={tempIcon(station.temp)} opacity={dim(station)}>
                <Popup>
                  <p className="popup__title">{station.temp}°F</p>
                  <p>Roadside sensor: {station.name}</p>
                  {station.surface && <p>Pavement sensor reads: {station.surface.toLowerCase()}</p>}
                  {station.vis !== null && <p>Visibility: {station.vis >= 10 ? "10+" : station.vis.toFixed(1)} mi</p>}
                  <p className="mono popup__time">Observed {ago(station.observed, now)}</p>
                </Popup>
              </Marker>
            ))}
          {data.signs.map((sign) => (
            <Marker key={sign.id} position={[sign.lat, sign.lon]} icon={ICONS.sign} opacity={dim(sign)}>
              <Popup>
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
              </Popup>
            </Marker>
          ))}
          {layers.cameras &&
            data.cameras.map((camera) => (
              <Marker
                key={`c${camera.id}`}
                position={[camera.lat, camera.lon]}
                icon={ICONS.camera}
                opacity={dim(camera)}
                title={`Camera: ${camera.location}`}
                eventHandlers={{ click: () => onCamera(camera.id) }}
              >
                <Tooltip direction="top" offset={[0, -12]} className="peek-tip">
                  <CameraPeek camera={camera} stamp={data.generatedAt} />
                </Tooltip>
              </Marker>
            ))}
          {data.events.filter(isUrgent).map((event) => (
            <Marker
              key={`e${event.id}`}
              position={[event.lat, event.lon]}
              icon={ICONS.urgent}
              opacity={dim(event)}
              zIndexOffset={1000}
            >
              <Popup>
                <p className="popup__title" style={{ color: URGENT_COLOR }}>
                  {eventLabel(event, now)}
                </p>
                <p>{event.description}</p>
                <p className="mono popup__time">Updated {ago(event.updated, now)}</p>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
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
        {TOUCH && !full && <p className="map-hint">Use two fingers to move the map</p>}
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
            Storm impact, next 3 days:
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
            Snow on the ground:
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
