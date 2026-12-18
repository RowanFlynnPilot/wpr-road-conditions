// Plans a drive between any two towns the routes stop at. Pure: no React, no clock.
// The routes meet at Wausau (and at Stevens Point), so a trip is the shortest walk
// through the towns, one route leg at a time.
import { weatherFlags } from "./commute";
import { CONDITION_ORDER } from "./conditions";
import type { Area, Condition, Hour, RoadEvent } from "./types";

/**
 * Straight lines between towns understate the road by about a tenth. 511's own stretch
 * lengths were tried instead (Dec 15, 2026) and are worse: stretches run past the ends
 * of a route, so Rhinelander came out 64% long.
 */
const ROAD_FACTOR = 1.1;
/** A covered trip may be this much longer than the straight line between its towns, and no more. */
export const MAX_DETOUR = 1.35;
/** Road miles along a route, town to town. */
export const routeMiles = (area: Area) => {
  const stops = area.strip?.stops ?? [];
  return stops.slice(1).reduce((sum, stop, index) => sum + miles(stops[index]!, stop), 0);
};
/** "45 min", "1 hr 35 min": a drive at highway speed, to the nearest five minutes. */
export function driveTime(roadMiles: number): string {
  const minutes = Math.max(5, Math.round(((roadMiles / TRIP_MPH) * 60) / 5) * 5);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}
/** A plain highway average; the page says to allow more in snow. */
export const TRIP_MPH = 58;

function miles(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 3958.8 * ROAD_FACTOR;
}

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
  spans: { id: number; from: number; to: number; condition: Condition; kept?: [number, number] }[];
  /** Events and cameras passed, as fractions of the leg in driving order. */
  marks: { kind: "event" | "camera"; id: number; at: number }[];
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
  // The routes all meet at Wausau, so some pairs of towns are only joined by a long way
  // round (Marshfield to Wisconsin Rapids by way of Wausau). That is not how anyone drives
  // it, and 511's data cannot route the direct road, so such a pair has no trip here.
  const spots = new Map(areas.flatMap((area) => area.strip?.stops.map((stop) => [stop.name, stop] as const) ?? []));
  const direct = miles(spots.get(from)!, spots.get(to)!);
  if (chain.reduce((sum, edge) => sum + edge.miles, 0) > direct * MAX_DETOUR) return null;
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
        // A stretch that runs past the leg's end: `kept` is the part driven, along the route's own line.
        const kept: [number, number] | undefined =
          span.from < lo - 0.002 || span.to > hi + 0.002 ? [Math.max(span.from, lo), Math.min(span.to, hi)] : undefined;
        return forward
          ? { id: span.id, from: a, to: b, condition: span.condition, kept }
          : { id: span.id, from: 1 - b, to: 1 - a, condition: span.condition, kept };
      })
      .sort((a, b) => a.from - b.from);
    const marks = strip.marks
      .filter((mark) => mark.at >= lo && mark.at <= hi)
      .map((mark) => ({ ...mark, at: forward ? (mark.at - lo) / width : 1 - (mark.at - lo) / width }));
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
      marks,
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

/** The forecast weather a trip would meet if it left at one hour: the worst of the towns passed, each at its own time. */
export interface Departure {
  /** Hours from now (0 is now). */
  ahead: number;
  leave: number;
  /** Heaviest snowfall met, inches an hour. */
  snow: number;
  ice: boolean;
  /** False when the forecast does not reach every town for this departure. */
  known: boolean;
}

const WET = 0.05;
export const isWet = (d: Departure) => d.ice || d.snow >= WET;

/** The same trip for a run of departure hours: weather only, since nobody forecasts the roads. */
export function departures(
  areas: Area[],
  forecasts: Record<string, Hour[]>,
  from: string,
  to: string,
  leaves: number[],
): Departure[] {
  return leaves.flatMap((leave, ahead) => {
    const trip = planTrip(areas, [], forecasts, from, to, leave);
    if (!trip) return [];
    const met = [trip.startWeather, ...trip.legs.map((leg) => leg.weather)];
    const hours = met.filter((hour): hour is Hour => hour !== null);
    return [{
      ahead,
      leave,
      snow: Math.max(0, ...hours.map((hour) => hour.snow)),
      ice: hours.some((hour) => hour.ice > 0 || hour.wx === "ice"),
      known: hours.length === met.length,
    }];
  });
}

/**
 * When the weather on the drive changes: the first dry departure if it is snowing on the
 * drive now, or the last dry one before the snow arrives. Null when every hour is alike.
 */
export function turningPoint(list: Departure[]): { kind: "clears" | "arrives"; at: Departure } | null {
  const known = list.filter((d) => d.known);
  if (known.length < 2) return null;
  const now = known[0]!;
  const change = known.find((d) => isWet(d) !== isWet(now));
  if (!change) return null;
  return { kind: isWet(now) ? "clears" : "arrives", at: change };
}

/** Things about the drive that the conditions do not say: darkness, a freeze on the way, wind, poor visibility. */
export function tripFlags(trip: Trip, from: string): string[] {
  const met = [{ town: from, hour: trip.startWeather }, ...trip.legs.map((leg) => ({ town: leg.to, hour: leg.weather }))].filter(
    (stop): stop is { town: string; hour: Hour } => stop.hour !== null,
  );
  if (met.length < 2) return [];
  const flags: string[] = [];
  const dark = met.filter((stop) => !stop.hour.day);
  if (dark.length === met.length) flags.push("It will be dark for the whole drive.");
  else if (dark.length > 0) {
    flags.push(met[0]!.hour.day ? `It gets dark before you reach ${dark[0]!.town}.` : "The drive starts in the dark.");
  }
  const freeze = met.find((stop) => stop.hour.temp <= 32);
  if (met[0]!.hour.temp > 32 && freeze) flags.push(`Temperatures fall to freezing by ${freeze.town}: wet pavement can ice over.`);
  // Wind, wind chill and visibility, each named for the town where it is worst.
  const hours = met.map((stop) => stop.hour);
  const at = (pick: (stop: (typeof met)[number]) => number) => `around ${met.reduce((a, b) => (pick(b) > pick(a) ? b : a)).town}`;
  for (const flag of weatherFlags(hours, "\u0000")) {
    const where = flag.startsWith("Gusts") ? at((s) => s.hour.gust ?? 0) : flag.startsWith("Wind chill") ? at((s) => -s.hour.feels) : at((s) => -(s.hour.vis ?? 99));
    flags.push(flag.replace("\u0000", where));
  }
  return flags;
}
