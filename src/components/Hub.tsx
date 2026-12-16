import { CONDITION_COLOR, CONDITION_ORDER } from "../conditions";
import type { Area } from "../types";

type XY = [number, number];

const WAUSAU: XY = [140, 112];
const lerp = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// Each route as a spoke from its first stop to its last. Schematic, but the
// bearings are roughly true: I-39 runs south, WIS 29 east tilts toward Green Bay,
// and US 10 leaves I-39 at Stevens Point (23% of the way to Madison).
const SOUTH_END: XY = [140, 222];
const SPOKES: Record<string, { from: XY; to: XY; label: XY; anchor: "start" | "middle" | "end" }> = {
  north: { from: WAUSAU, to: [140, 22], label: [140, 12], anchor: "middle" },
  south: { from: WAUSAU, to: SOUTH_END, label: [140, 239], anchor: "middle" },
  west: { from: WAUSAU, to: [14, 112], label: [8, 98], anchor: "start" },
  east: { from: WAUSAU, to: [264, 138], label: [272, 153], anchor: "end" },
  // The shorter trips: spokes about half as long, on their compass bearings.
  rhinelander: { from: WAUSAU, to: [180, 42], label: [186, 36], anchor: "start" },
  antigo: { from: WAUSAU, to: [208, 82], label: [215, 80], anchor: "start" },
  medford: { from: WAUSAU, to: [86, 60], label: [80, 54], anchor: "end" },
  marshfield: { from: WAUSAU, to: [82, 158], label: [72, 164], anchor: "end" },
  rapids: { from: WAUSAU, to: [108, 184], label: [102, 199], anchor: "end" },
  "fox-valley": { from: lerp(WAUSAU, SOUTH_END, 0.231), to: [256, 186], label: [272, 204], anchor: "end" },
};

interface Props {
  areas: Area[];
  selected: string;
  onSelect: (id: string) => void;
}

/** The whole network at a glance: Wausau at the hub, every route a spoke in its condition colors. */
export function Hub({ areas, selected, onSelect }: Props) {
  const routes = areas.filter((area) => area.strip && SPOKES[area.id]);
  if (routes.length === 0) return null;
  return (
    <svg className="hub" viewBox="0 0 280 244" role="group" aria-label="Routes out of Wausau, colored by road condition">
      {/* Range rings: a quiet sense of distance behind the spokes. */}
      {[42, 84, 126].map((r) => (
        <circle key={r} className="hub__ring" cx={WAUSAU[0]} cy={WAUSAU[1]} r={r} />
      ))}
      {routes.map((area, index) => {
        const spoke = SPOKES[area.id]!;
        const troubled = area.worst !== "Normal" && area.worst !== "No Report";
        const strip = area.strip!;
        const at = (t: number) => lerp(spoke.from, spoke.to, t);
        const spans = [...strip.spans].sort(
          (a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition),
        );
        const end = strip.stops.at(-1)!;
        return (
          <g
            key={area.id}
            className={["hub__route", selected === area.id && "hub__route--active", troubled && "hub__route--troubled"]
              .filter(Boolean)
              .join(" ")}
            style={{ animationDelay: `${index * 45}ms` }}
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
            <line className="hub__hit" x1={spoke.from[0]} y1={spoke.from[1]} x2={spoke.to[0]} y2={spoke.to[1]} />
            <line className="hub__casing" x1={spoke.from[0]} y1={spoke.from[1]} x2={spoke.to[0]} y2={spoke.to[1]} />
            {spans.map((span) => {
              const [x1, y1] = at(span.from);
              const [x2, y2] = at(span.to);
              return (
                <line key={span.id} className="hub__span" x1={x1} y1={y1} x2={x2} y2={y2} stroke={CONDITION_COLOR[span.condition]} />
              );
            })}
            {strip.stops.slice(1, -1).map((stop) => {
              const [cx, cy] = at(stop.at);
              return <circle key={stop.name} className="hub__stop" cx={cx} cy={cy} r="3.4" />;
            })}
            {/* The route's worst condition, as a cap on its far end. */}
            <circle className="hub__end" cx={spoke.to[0]} cy={spoke.to[1]} r="5.2" fill={CONDITION_COLOR[area.worst]} />
            <text className="hub__label" x={spoke.label[0]} y={spoke.label[1]} textAnchor={spoke.anchor}>
              {end.name}
            </text>
          </g>
        );
      })}
      <circle className="hub__home" cx={WAUSAU[0]} cy={WAUSAU[1]} r="7" />
      <text className="hub__label hub__label--home" x={WAUSAU[0] + 30} y={WAUSAU[1] + 1} textAnchor="start">
        Wausau
      </text>
    </svg>
  );
}
