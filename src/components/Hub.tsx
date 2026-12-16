import { useMemo } from "react";
import { COUNTIES } from "../assets/counties";
import { CONDITION_COLOR, CONDITION_ORDER } from "../conditions";
import type { Area, Segment } from "../types";

// A small real map: everything is placed by latitude and longitude, so the highways keep
// their true shapes and the towns their true bearings from Wausau.
const WEST = -91.55;
const NORTH = 46.08;
const SOUTH = 42.92;
const EAST = -87.85;
const SCALE = 110; // pixels per degree of latitude
const SQUEEZE = Math.cos((44.5 * Math.PI) / 180); // a degree of longitude is shorter this far north
const WIDTH = Math.round((EAST - WEST) * SQUEEZE * SCALE);
const HEIGHT = Math.round((NORTH - SOUTH) * SCALE);
const MILE = SCALE / 69.05;

const x = (lon: number) => ((lon - WEST) * SQUEEZE * SCALE).toFixed(1);
const y = (lat: number) => ((NORTH - lat) * SCALE).toFixed(1);
/** An SVG path through points given as [lat, lon]. */
const path = (line: readonly (readonly number[])[]) => line.map(([lat, lon], i) => `${i ? "L" : "M"}${x(lon!)} ${y(lat!)}`).join("");

const WAUSAU = { lat: 44.9591, lon: -89.6301 };

// Where each route's end-town label sits, relative to its dot. A new route gets the default.
const LABELS: Record<string, { dx: number; dy: number; anchor: "start" | "middle" | "end" }> = {
  north: { dx: 0, dy: -9, anchor: "middle" },
  rhinelander: { dx: 8, dy: 4, anchor: "start" },
  antigo: { dx: 8, dy: 4, anchor: "start" },
  east: { dx: 5, dy: 16, anchor: "end" },
  "fox-valley": { dx: 5, dy: 16, anchor: "end" },
  south: { dx: 9, dy: 4, anchor: "start" },
  rapids: { dx: -8, dy: 4, anchor: "end" },
  marshfield: { dx: -8, dy: 4, anchor: "end" },
  west: { dx: -4, dy: 15, anchor: "start" },
  medford: { dx: 0, dy: -9, anchor: "middle" },
};
const DEFAULT_LABEL = { dx: 8, dy: 4, anchor: "start" as const };

// The ten counties, drawn once: [lon, lat] rings from the Census outlines.
const COUNTY_PATHS = COUNTIES.features.map((feature) => {
  const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  return {
    name: feature.properties.name,
    d: polygons.flatMap((rings) => rings.map((ring) => `${path(ring.map(([lon, lat]) => [lat!, lon!]))}Z`)).join(""),
  };
});

interface Props {
  areas: Area[];
  segments: Segment[];
  selected: string;
  onSelect: (id: string) => void;
}

/** The network at a glance: every route out of Wausau on a small map, in its condition colors. */
export function Hub({ areas, segments, selected, onSelect }: Props) {
  const routes = useMemo(() => {
    const worstLast = [...segments].sort(
      (a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition),
    );
    return areas
      .filter((area) => area.strip && area.strip.stops.length > 1 && typeof area.strip.stops[0]!.lat === "number")
      .map((area) => {
        const mine = worstLast.filter((segment) => segment.areas.includes(area.id));
        const stops = area.strip!.stops;
        // Out of season there are no stretches to draw: the route is a plain line between its towns.
        const axis = path(stops.map((stop) => [stop.lat, stop.lon]));
        return {
          area,
          end: stops.at(-1)!,
          start: stops[0]!,
          lines: mine.map((segment) => ({ id: segment.id, color: CONDITION_COLOR[segment.condition], d: segment.lines.map(path).join("") })),
          axis,
          shape: mine.length ? mine.map((segment) => segment.lines.map(path).join("")).join("") : axis,
          bare: mine.length === 0,
        };
      });
  }, [areas, segments]);
  if (routes.length === 0) return null;
  // The picked route is drawn last, so it sits on top where routes share a highway.
  const ordered = [...routes].sort((a, b) => Number(a.area.id === selected) - Number(b.area.id === selected));

  return (
    <svg className="hub" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="Map of the routes out of Wausau, colored by road condition">
      {COUNTY_PATHS.map((county) => (
        <path key={county.name} className={county.name === "Marathon" ? "hub__county hub__county--home" : "hub__county"} d={county.d} />
      ))}
      {ordered.map(({ area, end, start, lines, shape, axis, bare }) => {
        const troubled = area.worst !== "Normal" && area.worst !== "No Report";
        const label = LABELS[area.id] ?? DEFAULT_LABEL;
        return (
          <g
            key={area.id}
            className={["hub__route", selected === area.id && "hub__route--active", troubled && "hub__route--troubled"]
              .filter(Boolean)
              .join(" ")}
            role="button"
            tabIndex={0}
            aria-label={`${area.label}: ${area.worst}`}
            onClick={() => onSelect(area.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(area.id);
              }
            }}
          >
            <path className="hub__hit" d={shape} />
            {/* Town to town, faintly: it carries the eye across a stretch 511 does not report. */}
            <path className="hub__axis" d={axis} />
            <path className="hub__casing" d={shape} />
            {bare ? (
              <path className="hub__span" d={shape} stroke={CONDITION_COLOR["No Report"]} />
            ) : (
              lines.map((line) => <path key={line.id} className="hub__span" d={line.d} stroke={line.color} />)
            )}
            {/* A route that does not start in Wausau (US 10 leaves from Stevens Point) marks where it does. */}
            {start.name !== "Wausau" && <circle className="hub__stop" cx={x(start.lon)} cy={y(start.lat)} r="2.4" />}
            <circle className="hub__stop" cx={x(end.lon)} cy={y(end.lat)} r="3.3" />
            <text
              className="hub__label"
              x={Number(x(end.lon)) + label.dx}
              y={Number(y(end.lat)) + label.dy}
              textAnchor={label.anchor}
            >
              {end.name}
            </text>
          </g>
        );
      })}
      <circle className="hub__home" cx={x(WAUSAU.lon)} cy={y(WAUSAU.lat)} r="5" />
      <text className="hub__label hub__label--home" x={Number(x(WAUSAU.lon)) + 8} y={Number(y(WAUSAU.lat)) - 27} textAnchor="start">
        Wausau
      </text>
      {/* A scale, as any map has. */}
      <g className="hub__scale" transform={`translate(12 ${HEIGHT - 12})`}>
        <path d={`M0 -4V0H${(25 * MILE).toFixed(1)}V-4`} />
        <text x={25 * MILE + 6} y="1">
          25 mi
        </text>
      </g>
    </svg>
  );
}
