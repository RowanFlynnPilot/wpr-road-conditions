import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { COUNTIES } from "../assets/counties";
import { FAR_COUNTIES } from "../assets/farCounties";
import { CONDITION_COLOR, CONDITION_ORDER } from "../conditions";
import type { Area, LatLon, Segment } from "../types";
import { shapeFor } from "../types";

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
const SNAP_MILES = 8;
// How near a route's last town a stretch must be to be cut off where it runs on past the town.
const TRIM_WITHIN = 20;

const x = (lon: number) => ((lon - WEST) * SQUEEZE * SCALE).toFixed(1);
const y = (lat: number) => ((NORTH - lat) * SCALE).toFixed(1);
/** An SVG path through points given as [lat, lon]. */
const path = (line: readonly (readonly number[])[]) => line.map(([lat, lon], i) => `${i ? "L" : "M"}${x(lon!)} ${y(lat!)}`).join("");

// Where each town's label sits, relative to its dot. A town not listed gets the default.
const LABELS: Record<string, { dx: number; dy: number; anchor: "start" | "middle" | "end" }> = {
  Minocqua: { dx: 0, dy: -9, anchor: "middle" },
  Rhinelander: { dx: 8, dy: 4, anchor: "start" },
  Antigo: { dx: 8, dy: 4, anchor: "start" },
  "Green Bay": { dx: 5, dy: 16, anchor: "end" },
  Appleton: { dx: 5, dy: 16, anchor: "end" },
  Madison: { dx: 9, dy: 4, anchor: "start" },
  "Wisconsin Rapids": { dx: -8, dy: 4, anchor: "end" },
  Marshfield: { dx: -8, dy: 4, anchor: "end" },
  "Chippewa Falls": { dx: -4, dy: 15, anchor: "start" },
  Medford: { dx: 0, dy: -9, anchor: "middle" },
  Wausau: { dx: 8, dy: -27, anchor: "start" },
  "Stevens Point": { dx: 8, dy: -4, anchor: "start" },
};
// Towns on the way that get a dot and a name of their own: where routes meet or begin.
const WAYPOINTS = ["Stevens Point"];
const DEFAULT_LABEL = { dx: 8, dy: 4, anchor: "start" as const };

// The ten counties, drawn once: [lon, lat] rings from the Census outlines.
const outlines = (counties: typeof COUNTIES) =>
  counties.features.map((feature) => {
    const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    return {
      name: feature.properties.name,
      d: polygons.flatMap((rings) => rings.map((ring) => `${path(ring.map(([lon, lat]) => [lat!, lon!]))}Z`)).join(""),
    };
  });
const COUNTY_PATHS = outlines(COUNTIES);
// The counties the long routes cross beyond the ten: fainter, as ground under those routes.
const FAR_PATHS = outlines(FAR_COUNTIES);

interface Props {
  areas: Area[];
  segments: Segment[];
  /** The town the reader starts from: marked as home. */
  origin: string;
  selected?: string;
  onSelect?: (id: string) => void;
  /** A picture only: nothing to click or tab to (the small card, which is one link already). */
  plain?: boolean;
}

/** The network at a glance: every route out of Wausau on a small map, in its condition colors. */
export function Hub({ areas, segments, origin, selected = "", onSelect, plain = false }: Props) {
  const routes = useMemo(() => {
    const worstLast = [...segments].sort(
      (a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition),
    );
    return areas
      .filter((area) => area.strip && area.strip.stops.length > 1 && typeof area.strip.stops[0]!.lat === "number")
      .map((area) => {
        const mine = worstLast
          .filter((segment) => segment.areas.includes(area.id))
          .map((segment) => ({ ...segment, lines: shapeFor(segment, area.id) }));
        // A town's dot goes on its highway when the two are close: Madison's centre is six miles
        // off the interstate, and a dot beside the end of its line read as a route that missed.
        const last = area.strip!.stops.at(-1)!;
        let near = SNAP_MILES;
        let on: readonly number[] | null = null;
        for (const segment of mine) {
          for (const line of segment.lines) {
            for (const point of line) {
              const miles = Math.hypot((point[0]! - last.lat) * 69.05, (point[1]! - last.lon) * 69.05 * SQUEEZE);
              if (miles < near) [near, on] = [miles, point];
            }
          }
        }
        const stops = on ? [...area.strip!.stops.slice(0, -1), { ...last, lat: on[0]!, lon: on[1]! }] : area.strip!.stops;
        // 511's stretches run on past a route's last town (the interstate past Madison): the
        // route stops at its dot. "Past" is measured along the way in from the town before.
        const end = stops.at(-1)!;
        const prev = stops.at(-2)!;
        const [ux, uy] = [(end.lon - prev.lon) * 69.05 * SQUEEZE, (end.lat - prev.lat) * 69.05];
        const beyond = (point: readonly number[]) => {
          const [dx, dy] = [(point[1]! - end.lon) * 69.05 * SQUEEZE, (point[0]! - end.lat) * 69.05];
          return Math.hypot(dx, dy) < TRIM_WITHIN ? (dx * ux + dy * uy) / (Math.hypot(ux, uy) || 1) : -1;
        };
        const trim = (line: LatLon[]): LatLon[][] => {
          const runs: LatLon[][] = [];
          let run: LatLon[] = [];
          line.forEach((point, i) => {
            const d = beyond(point);
            const before = i > 0 ? line[i - 1]! : null;
            const was = before ? beyond(before) : d;
            // Where the line crosses the town's own mark, cut it exactly there.
            if (before && was > 0 !== d > 0) {
              const t = was / (was - d);
              run.push([before[0] + (point[0] - before[0]) * t, before[1] + (point[1] - before[1]) * t]);
            }
            if (d > 0) {
              if (run.length > 1) runs.push(run);
              run = [];
            } else run.push(point);
          });
          if (run.length > 1) runs.push(run);
          return runs;
        };
        const kept = mine.map((segment) => ({ ...segment, lines: segment.lines.flatMap(trim) })).filter((segment) => segment.lines.length > 0);
        // Out of season there are no stretches to draw: the route is a plain line between its towns.
        const axis = path(stops.map((stop) => [stop.lat, stop.lon]));
        return {
          area,
          end: stops.at(-1)!,
          lines: kept.map((segment) => ({ id: segment.id, color: CONDITION_COLOR[segment.condition], d: segment.lines.map(path).join("") })),
          axis,
          shape: kept.length ? kept.map((segment) => segment.lines.map(path).join("")).join("") : axis,
          bare: kept.length === 0,
        };
      });
  }, [areas, segments]);
  // The routes grow outward from the reader's town once, when the map first appears. Not in a
  // picture (`plain`), and not for a reader who has asked for less motion.
  const clip = useId();
  const [moving] = useState(() => !plain && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (routes.length === 0) return null;
  const home = routes.flatMap((route) => route.area.strip!.stops).find((stop) => stop.name === origin);
  const homeLabel = LABELS[origin] ?? DEFAULT_LABEL;
  // As far as the growing circle must go: from the reader's town to the map's farthest corner.
  const reach = home
    ? Math.max(...[0, WIDTH].flatMap((cx) => [0, HEIGHT].map((cy) => Math.hypot(cx - Number(x(home.lon)), cy - Number(y(home.lat))))))
    : 0;
  // The picked route is drawn last, so it sits on top where routes share a highway.
  const ordered = [...routes].sort((a, b) => Number(a.area.id === selected) - Number(b.area.id === selected));

  return (
    <svg
      className="hub"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      {...(plain ? { "aria-hidden": true } : { role: "group", "aria-label": `Map of the routes out of ${origin}, colored by road condition` })}
    >
      {/* Kept inside the frame: these counties run past the map's edges, and the map lets labels overflow. */}
      <clipPath id={`${clip}f`}>
        <rect width={WIDTH} height={HEIGHT} />
      </clipPath>
      <g clipPath={`url(#${clip}f)`}>
        {FAR_PATHS.map((county) => (
          <path key={county.name} className={plain ? "hub__county hub__county--far hub__county--plain" : "hub__county hub__county--far"} d={county.d} />
        ))}
      </g>
      {COUNTY_PATHS.map((county) => (
        <path key={county.name} className={county.name === "Marathon" ? "hub__county hub__county--home" : "hub__county"} d={county.d} />
      ))}
      {moving && home && (
        <clipPath id={clip}>
          <circle cx={x(home.lon)} cy={y(home.lat)} r={reach}>
            <animate attributeName="r" from="0" to={reach} dur="1.5s" calcMode="spline" keyTimes="0;1" keySplines="0.3 0 0.4 1" fill="freeze" />
          </circle>
        </clipPath>
      )}
      <g clipPath={moving && home ? `url(#${clip})` : undefined}>
      {ordered.map(({ area, end, lines, shape, bare }) => {
        const troubled = area.worst !== "Normal" && area.worst !== "No Report";
        const label = LABELS[end.name] ?? DEFAULT_LABEL;
        return (
          <g
            key={area.id}
            className={["hub__route", selected === area.id && "hub__route--active", troubled && "hub__route--troubled"]
              .filter(Boolean)
              .join(" ")}
            {...(plain
              ? {}
              : {
                  role: "button",
                  tabIndex: 0,
                  // The spoken name carries the town printed beside the line.
                  "aria-label": `${area.label.includes(end.name) ? area.label : `${end.name}, ${area.label}`}: ${area.worst}`,
                  onClick: () => onSelect?.(area.id),
                  onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect?.(area.id);
                    }
                  },
                })}
          >
            <path className="hub__hit" d={shape} />
            <path className="hub__casing" d={shape} />
            {bare ? (
              <path className="hub__span" d={shape} stroke={CONDITION_COLOR["No Report"]} />
            ) : (
              lines.map((line) => <path key={line.id} className="hub__span" d={line.d} stroke={line.color} />)
            )}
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
      </g>
      {WAYPOINTS.filter((name) => name !== origin && !routes.some((route) => route.end.name === name)).map((name) => {
        const stop = routes.flatMap((route) => route.area.strip!.stops).find((s) => s.name === name);
        const label = LABELS[name] ?? DEFAULT_LABEL;
        return stop ? (
          <g key={name} className="hub__waypoint">
            <circle className="hub__stop" cx={x(stop.lon)} cy={y(stop.lat)} r="2.8" />
            <text className="hub__label" x={Number(x(stop.lon)) + label.dx} y={Number(y(stop.lat)) + label.dy} textAnchor={label.anchor}>
              {name}
            </text>
          </g>
        ) : null;
      })}
      {home && (
        <>
          {moving && <circle className="hub__pulse" cx={x(home.lon)} cy={y(home.lat)} r="5" />}
          <circle className="hub__home" cx={x(home.lon)} cy={y(home.lat)} r="5" />
          <text
            className="hub__label hub__label--home"
            x={Number(x(home.lon)) + homeLabel.dx}
            y={Number(y(home.lat)) + homeLabel.dy}
            textAnchor={homeLabel.anchor}
          >
            {origin}
          </text>
        </>
      )}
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
