import L, { type LatLngBoundsExpression } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import {
  CONDITION_COLOR,
  CONDITION_ORDER,
  ROUTINE_COLOR,
  URGENT_COLOR,
  ago,
  eventLabel,
  isUrgent,
} from "../conditions";
import type { Area, Conditions, LatLon } from "../types";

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

const tempIcon = (temp: number) =>
  L.divIcon({ className: "pin pin--temp", html: `${temp}°`, iconSize: [34, 20], iconAnchor: [17, 10] });

type Layer = "radar" | "cameras" | "temps" | "roadwork";

const LAYERS: { id: Layer; label: string }[] = [
  { id: "radar", label: "Radar" },
  { id: "cameras", label: "Cameras" },
  { id: "temps", label: "Temperatures" },
  { id: "roadwork", label: "Roadwork" },
];

interface Props {
  data: Conditions;
  areaId: string;
  /** A route card under the pointer: drawn bolder, without moving the map. */
  hoverId: string | null;
  now: number;
  onCamera: (id: number) => void;
  onSelect: (areaId: string) => void;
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

function FitToArea({ points }: { points: LatLon[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    const bounds = points as LatLngBoundsExpression;
    if (REDUCED) map.fitBounds(bounds, { padding: [28, 28] });
    else map.flyToBounds(bounds, { padding: [28, 28], duration: 0.8 });
  }, [map, points]);
  return null;
}

export function RoadMap({ data, areaId, hoverId, now, onCamera, onSelect }: Props) {
  const cell = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLElement>(null);
  usePinned(cell, inner);
  const previewed = (item: { areas: string[] }) => hoverId !== null && hoverId !== areaId && item.areas.includes(hoverId);
  const routesOf = (item: { areas: string[] }) =>
    data.areas.filter((a) => a.strip !== null && a.id !== areaId && item.areas.includes(a.id));
  const [layers, setLayers] = useState<Record<Layer, boolean>>({
    // Radar starts on when there is something to see.
    radar: data.alerts.length > 0 || (data.outlook?.[0]?.snow ?? 0) > 0,
    cameras: true,
    temps: true,
    roadwork: false,
  });
  const inArea = (item: { areas: string[] }) => item.areas.includes(areaId);
  const dim = (item: { areas: string[] }) => (inArea(item) ? 1 : 0.28);
  // Only the selected area's geometry: a refresh that changes nothing must not move the map.
  const areaPoints = useMemo(
    () => data.segments.filter((s) => s.areas.includes(areaId)).flatMap((s) => s.lines.flat()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [areaId, data.segments.length],
  );
  // Draw the worst conditions last so they sit on top where segments overlap.
  const segments = useMemo(
    () =>
      [...data.segments].sort(
        (a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition),
      ),
    [data.segments],
  );
  const available: Record<Layer, boolean> = {
    radar: true,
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
              onClick={() => setLayers((current) => ({ ...current, [layer.id]: !current[layer.id] }))}
            >
              {layer.label}
            </button>
          ))}
        </div>
      </div>
      <div className="map-frame">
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
          {layers.radar && (
            <TileLayer
              key={data.generatedAt}
              className="tiles-radar"
              url={`${RADAR}?t=${data.generatedAt}`}
              opacity={0.6}
              attribution='Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>'
            />
          )}
          <FitToArea points={areaPoints} />
          <KeepSized />

          {segments.map((segment) => (
            <Polyline
              key={`casing${segment.id}`}
              positions={segment.lines}
              interactive={false}
              pathOptions={
                previewed(segment)
                  ? { color: "#16302c", weight: 11, opacity: 0.9 }
                  : { color: "#ffffff", weight: 9, opacity: inArea(segment) ? 0.95 : 0.35 }
              }
            />
          ))}
          {segments.map((segment) => (
            <Polyline
              key={segment.id}
              positions={segment.lines}
              pathOptions={{
                color: CONDITION_COLOR[segment.condition],
                weight: 5,
                opacity: previewed(segment) ? 1 : dim(segment),
              }}
            >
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
          ))}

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
                <Tooltip direction="top" offset={[0, -10]}>
                  Camera: {camera.location}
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
        {TOUCH && <p className="map-hint">Use two fingers to move the map</p>}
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
      </ul>
    </section>
    </div>
  );
}
