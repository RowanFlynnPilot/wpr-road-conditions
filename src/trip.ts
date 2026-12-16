// Plans a drive between any two towns the routes stop at. Pure: no React, no clock.
// The routes meet at Wausau (and at Stevens Point), so a trip is the shortest walk
// through the towns, one route leg at a time.
import { CONDITION_ORDER } from "./conditions";
import type { Area, Condition, Hour, RoadEvent } from "./types";

/**
 * Straight lines between towns understate the road by about a tenth. 511's own stretch
 * lengths were tried instead (Dec 15, 2026) and are worse: stretches run past the ends
 * of a route, so Rhinelander came out 64% long.
 */
const ROAD_FACTOR = 1.1;
/** A plain highway average; the page says to allow more in snow. */
export const TRIP_MPH = 58;

const miles = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 3958.8 * ROAD_FACTOR;
};

interface Edge {
  from: string;
  to: string;
  area: Area;
  /** Positions along the area's strip, 0 to 1. `fromAt` > `toAt` when driven toward the route's start. */
  fromAt: number;
  toAt: number;
  miles: number;
}

export interface TripLeg {
  from: string;
  to: string;
  area: Area;
  miles: number;
  /** Unix seconds at each end, at highway speed. */
  leave: number;
  arrive: number;
  /** Reported conditions in driving order, as fractions of the leg. */
  spans: { from: number; to: number; condition: Condition }[];
  /** The reported stretches this leg drives over, for the map. */
  segmentIds: number[];
  worst: Condition;
  events: RoadEvent[];
  /** The forecast hour that contains the arrival, if the forecast reaches that far. */
  weather: Hour | null;
}

export interface Trip {
  legs: TripLeg[];
  miles: number;
  leave: number;
  arrive: number;
  worst: Condition;
  events: RoadEvent[];
  /** Forecast at the starting town when leaving. */
  startWeather: Hour | null;
}

/** "Green Bay" -> "green-bay", for a link. */
export const townSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** The two towns in a link's fragment ("trip=marshfield:green-bay"), or null. */
export function tripFromHash(hash: string, towns: string[]): { from: string; to: string } | null {
  const match = /^#?trip=([a-z0-9-]+):([a-z0-9-]+)$/.exec(hash);
  if (!match) return null;
  const from = towns.find((name) => townSlug(name) === match[1]);
  const to = towns.find((name) => townSlug(name) === match[2]);
  return from && to && from !== to ? { from, to } : null;
}

export const tripHash = (from: string, to: string) => `trip=${townSlug(from)}:${townSlug(to)}`;

export function tripTowns(areas: Area[]): string[] {
  const names = new Set(areas.flatMap((area) => area.strip?.stops.filter((s) => typeof s.lat === "number").map((s) => s.name) ?? []));
  return [...names].sort((a, b) => (a === "Wausau" ? -1 : b === "Wausau" ? 1 : a.localeCompare(b)));
}

function edges(areas: Area[]): Edge[] {
  const out: Edge[] = [];
  for (const area of areas) {
    const stops = area.strip?.stops ?? [];
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i]!;
      const b = stops[i + 1]!;
      if (typeof a.lat !== "number" || typeof b.lat !== "number") continue;
      const length = miles(a, b);
      out.push({ from: a.name, to: b.name, area, fromAt: a.at, toAt: b.at, miles: length });
      out.push({ from: b.name, to: a.name, area, fromAt: b.at, toAt: a.at, miles: length });
    }
  }
  return out;
}

/** Shortest chain of route legs from one town to another; null when there is none. */
function path(areas: Area[], from: string, to: string): Edge[] | null {
  const all = edges(areas);
  const best = new Map<string, { miles: number; via: Edge | null }>([[from, { miles: 0, via: null }]]);
  const open = new Set([from]);
  while (open.size) {
    const here = [...open].reduce((a, b) => (best.get(a)!.miles <= best.get(b)!.miles ? a : b));
    open.delete(here);
    if (here === to) break;
    for (const edge of all) {
      if (edge.from !== here) continue;
      const total = best.get(here)!.miles + edge.miles;
      if (total < (best.get(edge.to)?.miles ?? Infinity)) {
        best.set(edge.to, { miles: total, via: edge });
        open.add(edge.to);
      }
    }
  }
  if (!best.has(to)) return null;
  const chain: Edge[] = [];
  for (let at = to; at !== from; ) {
    const via = best.get(at)!.via!;
    chain.unshift(via);
    at = via.from;
  }
  return chain;
}

const worstOf = (conditions: Condition[]): Condition => {
  const reported = conditions.filter((c) => c !== "No Report");
  if (reported.length === 0) return "No Report";
  return reported.reduce((a, b) => (CONDITION_ORDER.indexOf(b) < CONDITION_ORDER.indexOf(a) ? b : a));
};

const hourAt = (hours: Hour[] | undefined, unix: number) => hours?.find((h) => h.t <= unix && unix < h.t + 3600) ?? null;

export function planTrip(
  areas: Area[],
  events: RoadEvent[],
  forecasts: Record<string, Hour[]>,
  from: string,
  to: string,
  leave: number,
): Trip | null {
  if (from === to) return null;
  const chain = path(areas, from, to);
  if (!chain) return null;
  const byId = new Map(events.map((event) => [event.id, event]));
  let clock = leave;
  const legs = chain.map((edge): TripLeg => {
    const lo = Math.min(edge.fromAt, edge.toAt);
    const hi = Math.max(edge.fromAt, edge.toAt);
    const width = hi - lo || 1;
    const forward = edge.toAt > edge.fromAt;
    const strip = edge.area.strip!;
    const under = strip.spans.filter((span) => span.to > lo && span.from < hi);
    const spans = under
      .map((span) => {
        const a = (Math.max(span.from, lo) - lo) / width;
        const b = (Math.min(span.to, hi) - lo) / width;
        return forward ? { from: a, to: b, condition: span.condition } : { from: 1 - b, to: 1 - a, condition: span.condition };
      })
      .sort((a, b) => a.from - b.from);
    const onLeg = strip.marks
      .filter((mark) => mark.kind === "event" && mark.at >= lo && mark.at <= hi)
      .flatMap((mark) => byId.get(mark.id) ?? []);
    const start = clock;
    clock += (edge.miles / TRIP_MPH) * 3600;
    return {
      from: edge.from,
      to: edge.to,
      area: edge.area,
      miles: edge.miles,
      leave: start,
      arrive: clock,
      spans,
      segmentIds: under.map((span) => span.id),
      worst: worstOf(spans.map((span) => span.condition)),
      events: onLeg,
      weather: hourAt(forecasts[edge.to], clock),
    };
  });
  const seen = new Set<number>();
  return {
    legs,
    miles: legs.reduce((sum, leg) => sum + leg.miles, 0),
    leave,
    arrive: clock,
    worst: worstOf(legs.map((leg) => leg.worst)),
    events: legs.flatMap((leg) => leg.events).filter((event) => !seen.has(event.id) && seen.add(event.id)),
    startWeather: hourAt(forecasts[from], leave),
  };
}
