import { CONDITION_COLOR, CONDITION_ORDER } from "../conditions";
import { shapeFor, type Area, type Segment } from "../types";

const W = 96;
const H = 72;
const PAD = 7;

/**
 * A card's picture of its drive: the real shape of the highways, in their condition
 * colors, from the starting town (ring) to the destination (dot). For the county and
 * the region, every reported highway in it.
 */
export function RouteThumb({ area, segments }: { area: Area; segments: Segment[] }) {
  const mine = segments
    .filter((segment) => segment.areas.includes(area.id))
    .map((segment) => ({ ...segment, lines: shapeFor(segment, area.id) }))
    .sort((a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition));
  const stops = area.strip?.stops.filter((stop) => typeof stop.lat === "number") ?? [];
  const points = [...mine.flatMap((segment) => segment.lines.flat()), ...stops.map((stop) => [stop.lat, stop.lon] as const)];
  if (points.length < 2) return null;

  // Fit everything in the box, with east-west squeezed as it is at this latitude.
  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lons);
  const east = Math.max(...lons);
  const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const scale = Math.min((W - 2 * PAD) / Math.max((east - west) * squeeze, 0.01), (H - 2 * PAD) / Math.max(north - south, 0.01));
  const left = (W - (east - west) * squeeze * scale) / 2;
  const top = (H - (north - south) * scale) / 2;
  const x = (lon: number) => (left + (lon - west) * squeeze * scale).toFixed(1);
  const y = (lat: number) => (top + (north - lat) * scale).toFixed(1);
  const path = (line: readonly (readonly number[])[]) => line.map(([lat, lon], i) => `${i ? "L" : "M"}${x(lon!)} ${y(lat!)}`).join("");
  const shape = mine.map((segment) => segment.lines.map(path).join("")).join("");
  const first = stops[0];
  const last = stops.at(-1);

  return (
    <svg className="thumb" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {/* With no stretches reported (out of season) the drive is a plain line between its towns. */}
      {stops.length > 1 && mine.length === 0 && <path className="thumb__axis" d={path(stops.map((stop) => [stop.lat, stop.lon]))} />}
      <path className="thumb__bed" d={shape} />
      {mine.map((segment) => (
        <path key={segment.id} className="thumb__road" d={segment.lines.map(path).join("")} stroke={CONDITION_COLOR[segment.condition]} />
      ))}
      {first && <circle className="thumb__from" cx={x(first.lon)} cy={y(first.lat)} r="3" />}
      {last && last !== first && <circle className="thumb__to" cx={x(last.lon)} cy={y(last.lat)} r="3.4" />}
    </svg>
  );
}
