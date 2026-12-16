// The cards from another town. The published data is centered on Wausau: its routes run
// out of Wausau. A reader who starts somewhere else gets the same kind of card for each
// place they can sensibly drive to over those routes, built here from the route data.
import { CONDITION_ORDER, inEffect, roadLabel } from "./conditions";
import { MAX_DETOUR, planTrip, townSlug, tripTowns } from "./trip";
import type { Area, Condition, Conditions, LatLon, Segment } from "./types";

export const HOME_TOWN = "Wausau";
/** A trip this short sits with the nearby towns; a longer one with the long trips. */
const NEAR_MILES = 60;

export { MAX_DETOUR };

/** Every town a reader can start from. */
export const originTowns = (data: Conditions) => tripTowns(data.areas);

/** The data without the connector routes, which are for building trips and have no card. */
export function withoutLinks(data: Conditions): Conditions {
  return data.areas.some((area) => area.group === "link")
    ? { ...data, areas: data.areas.filter((area) => area.group !== "link") }
    : data;
}

/** Where the cards lead: both ends of every route that has a card of its own (so Wausau, Stevens Point and each far end). */
function destinations(areas: Area[]): string[] {
  const ends = areas.flatMap((area) =>
    area.strip && area.group !== "link" ? [area.strip.stops[0]!.name, area.strip.stops.at(-1)!.name] : [],
  );
  return [...new Set([HOME_TOWN, ...ends])];
}

const POINTS = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"];
function heading(from: { lat: number; lon: number }, to: { lat: number; lon: number }): string {
  const east = (to.lon - from.lon) * Math.cos((from.lat * Math.PI) / 180);
  const degrees = (Math.atan2(east, to.lat - from.lat) * 180) / Math.PI;
  return POINTS[Math.round(((degrees + 360) % 360) / 45) % 8]!;
}

// The same rules as the scraper's `trend` (config.TREND_*), applied to the stretches of one trip.
const TREND_WINDOW = [40 * 60, 90 * 60] as const;
const TREND_SECONDS = 60 * 60;
const TREND_MIN_MILES = 5;
/** Best to worst, as the scraper numbers them in its history (config.CONDITIONS). */
const RANK: Condition[] = ["Normal", "Partially Covered", "Completely Covered", "Travel Not Advised"];

/** Each stretch's condition about an hour ago, or null when no run of that age kept them. */
function snapshotAnHourAgo(data: Conditions): Record<string, number> | null {
  const aged = (data.history ?? []).filter((entry) => {
    const age = data.generatedAt - entry.t;
    return entry.segments && age >= TREND_WINDOW[0] && age <= TREND_WINDOW[1];
  });
  if (aged.length === 0) return null;
  const nearest = aged.reduce((a, b) =>
    Math.abs(data.generatedAt - a.t - TREND_SECONDS) <= Math.abs(data.generatedAt - b.t - TREND_SECONDS) ? a : b,
  );
  return nearest.segments!;
}

/** "worse" or "better" against an hour ago, for the stretches a trip drives (id -> miles driven on it). */
export function tripTrend(
  driven: Map<number, number>,
  segments: Map<number, Pick<Segment, "condition">>,
  then: Record<string, number>,
): Area["trend"] {
  const now = { worst: -1, miles: 0 };
  const before = { worst: -1, miles: 0 };
  for (const [id, miles] of driven) {
    const was = then[id];
    const segment = segments.get(id);
    if (was === undefined || !segment) continue; // a stretch with no past: leave it out of both sides
    const rank = RANK.indexOf(segment.condition); // -1 with no report
    now.worst = Math.max(now.worst, rank);
    before.worst = Math.max(before.worst, was);
    if (rank >= 1) now.miles += miles;
    if (was >= 1) before.miles += miles;
  }
  if (now.worst < 0 || before.worst < 0) return null;
  if (now.worst !== before.worst) return now.worst > before.worst ? "worse" : "better";
  const change = now.miles - before.miles;
  if (Math.abs(change) < Math.max(TREND_MIN_MILES, 0.25 * Math.max(now.miles, before.miles))) return null;
  return change > 0 ? "worse" : "better";
}

export const tripAreaId = (from: string, to: string) => `from:${townSlug(from)}:${townSlug(to)}`;

/** The starting town named in a card's id ("from:marshfield:green-bay"), or null for a Wausau route. */
export function originOfId(id: string, towns: string[]): string | null {
  const match = /^from:([a-z0-9-]+):[a-z0-9-]+$/.exec(id);
  return (match && towns.find((name) => townSlug(name) === match[1])) || null;
}

/** How far along a route's line (the straight lines between its stops, 0 to 1) a point sits. Mirrors `geo.locate`. */
function along(point: LatLon, area: Area): number {
  const stops = area.strip!.stops;
  const k = Math.cos((stops[0]!.lat * Math.PI) / 180);
  const xy = (lat: number, lon: number) => [lon * k, lat] as const;
  const [px, py] = xy(point[0], point[1]);
  let best = { at: 0, off: Infinity };
  for (let i = 0; i + 1 < stops.length; i++) {
    const [ax, ay] = xy(stops[i]!.lat, stops[i]!.lon);
    const [bx, by] = xy(stops[i + 1]!.lat, stops[i + 1]!.lon);
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (off < best.off) best = { at: stops[i]!.at + t * (stops[i + 1]!.at - stops[i]!.at), off };
  }
  return best.at;
}

/** The runs of a line that lie between two places along a route, cut exactly at the ends. */
export function clipLine(line: LatLon[], area: Area, [lo, hi]: [number, number]): LatLon[][] {
  const ats = line.map((point) => along(point, area));
  const runs: LatLon[][] = [];
  let run: LatLon[] = [];
  const flush = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  for (let i = 0; i + 1 < line.length; i++) {
    const [p, q, a, b] = [line[i]!, line[i + 1]!, ats[i]!, ats[i + 1]!];
    let enter = 0;
    let exit = 1;
    if (a === b) {
      if (a < lo || a > hi) exit = 0;
    } else {
      const t0 = (lo - a) / (b - a);
      const t1 = (hi - a) / (b - a);
      enter = Math.max(0, Math.min(t0, t1));
      exit = Math.min(1, Math.max(t0, t1));
    }
    if (enter >= exit) {
      flush();
      continue;
    }
    const lerp = (t: number): LatLon => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    if (run.length === 0 || enter > 0) {
      flush();
      run = [lerp(enter)];
    }
    run.push(lerp(exit));
    if (exit < 1) flush();
  }
  flush();
  return runs;
}

/**
 * The same data seen from another town: the county and region cards stay, and the route
 * cards become one per destination. Every stretch, event, camera, sign and alert on a
 * trip is tagged with that trip's id, so the rest of the page treats it as any other area.
 */
export function withOrigin(data: Conditions, origin: string): Conditions {
  if (origin === HOME_TOWN || !originTowns(data).includes(origin)) return withoutLinks(data);
  const routes = data.areas.filter((area) => area.strip);
  const stopOf = new Map(routes.flatMap((area) => area.strip!.stops.map((stop) => [stop.name, stop] as const)));
  const updatedOf = new Map(data.segments.map((segment) => [segment.id, segment.updated]));
  const roadOf = new Map(data.segments.map((segment) => [segment.id, segment.roadway]));
  const segmentOf = new Map(data.segments.map((segment) => [segment.id, segment]));
  const partTags = new Map<number, Record<string, LatLon[][]>>();
  // Per trip: for each stretch, the pieces of it the trip drives (no `kept` when a leg takes all of it).
  const pieces = new Map<number, { area: Area; kept: [number, number] | undefined }[]>();
  const hourAgo = snapshotAnHourAgo(data);
  const nowMs = data.generatedAt * 1000;
  const tags = { segments: new Map<number, string[]>(), events: new Map<number, string[]>(), cameras: new Map<number, string[]>() };
  const tag = (map: Map<number, string[]>, key: number, id: string) => map.set(key, [...(map.get(key) ?? []), id]);
  const viaRoutes = new Map<string, Set<string>>(); // trip id -> the Wausau routes it runs over

  const trips = destinations(data.areas)
    .filter((name) => name !== origin)
    .flatMap((name) => planTrip(routes, data.events, {}, origin, name, data.generatedAt) ?? [])
    .sort((a, b) => a.miles - b.miles)
    .map((trip): Area => {
      const destination = trip.legs.at(-1)!.to;
      const id = tripAreaId(origin, destination);
      const miles = Object.fromEntries(CONDITION_ORDER.map((c) => [c, 0])) as Record<Condition, number>;
      const spans: NonNullable<Area["strip"]>["spans"] = [];
      const marks: NonNullable<Area["strip"]>["marks"] = [];
      const stops = [{ ...stopOf.get(origin)!, at: 0 }];
      let driven = 0;
      const drivenMiles = new Map<number, number>();
      pieces.clear();
      for (const leg of trip.legs) {
        const lo = driven / trip.miles;
        const share = leg.miles / trip.miles;
        for (const span of leg.spans) {
          const last = spans.at(-1);
          // A stretch that straddles a town comes back in the next leg: it is one stretch.
          if (last && last.id === span.id) last.to = lo + span.to * share;
          else spans.push({ id: span.id, from: lo + span.from * share, to: lo + span.to * share, condition: span.condition });
          miles[span.condition] += (span.to - span.from) * leg.miles;
          drivenMiles.set(span.id, (drivenMiles.get(span.id) ?? 0) + (span.to - span.from) * leg.miles);
          pieces.set(span.id, [...(pieces.get(span.id) ?? []), { area: leg.area, kept: span.kept }]);
          if (!tags.segments.get(span.id)?.includes(id)) tag(tags.segments, span.id, id);
        }
        for (const mark of leg.marks) {
          // A camera or event sitting exactly on a town belongs to both legs; show it once.
          if (marks.some((seen) => seen.kind === mark.kind && seen.id === mark.id)) continue;
          marks.push({ ...mark, at: lo + mark.at * share });
          tag(mark.kind === "event" ? tags.events : tags.cameras, mark.id, id);
        }
        driven += leg.miles;
        stops.push({ ...stopOf.get(leg.to)!, at: driven / trip.miles });
        viaRoutes.set(id, (viaRoutes.get(id) ?? new Set()).add(leg.area.id));
      }
      // Where the trip drives only part of a stretch, light only that part: the part its route
      // takes (a highway left at a junction), cut again where the trip ends short of the stretch.
      for (const [segmentId, taken] of pieces) {
        const segment = segmentOf.get(segmentId);
        if (!segment) continue;
        // Two legs that meet at a town inside the stretch drive all of it between them.
        const joined: typeof taken = [];
        for (const piece of taken) {
          const last = joined.at(-1);
          if (last?.kept && piece.kept && last.area.id === piece.area.id && Math.abs(Math.min(...piece.kept) - Math.max(...last.kept)) < 1e-6) {
            last.kept = [Math.min(...last.kept), Math.max(...piece.kept)];
          } else if (last?.kept && piece.kept && last.area.id === piece.area.id && Math.abs(Math.max(...piece.kept) - Math.min(...last.kept)) < 1e-6) {
            last.kept = [Math.min(...piece.kept), Math.max(...last.kept)];
          } else joined.push({ ...piece });
        }
        const covers = (piece: (typeof taken)[number]) => {
          const span = piece.area.strip!.spans.find((s) => s.id === segmentId);
          return !piece.kept || (span !== undefined && piece.kept[0] <= span.from + 0.002 && piece.kept[1] >= span.to - 0.002);
        };
        const whole = joined.find(covers);
        const shape = (area: Area) => segment.parts?.[area.id] ?? segment.lines ?? [];
        const part = whole
          ? segment.parts?.[whole.area.id]
          : joined.flatMap((piece) => shape(piece.area).flatMap((line) => clipLine(line, piece.area, piece.kept!)));
        if (part?.length) partTags.set(segmentId, { ...partTags.get(segmentId), [id]: part });
      }
      // The highways actually driven, in order, from the stretches on the trip (ignoring a short crossing).
      const driven_ = spans
        .filter((span) => (span.to - span.from) * trip.miles >= 2)
        .map((span) => roadLabel((roadOf.get(span.id) ?? "").split(",")[0]!.trim()))
        .filter(Boolean);
      const highways = driven_.length
        ? [...new Set(driven_)]
        : [...new Set(trip.legs.flatMap((leg) => leg.area.via.split(" · ")))];
      const full = trip.events.filter((event) => event.fullClosure);
      const updated = spans.map((span) => updatedOf.get(span.id) ?? 0);
      return {
        id,
        group: trip.miles < NEAR_MILES ? "near" : "far",
        label: `${heading(stopOf.get(origin)!, stopOf.get(destination)!)} to ${destination}`,
        via: highways.slice(0, 3).join(" · "),
        worst: trip.worst,
        miles: Object.fromEntries(CONDITION_ORDER.map((c) => [c, Math.round(miles[c] * 10) / 10])) as Record<Condition, number>,
        updated: updated.length ? Math.max(...updated) : null,
        closureCount: full.filter((event) => !event.planned).length,
        closedNowCount: full.filter((event) => event.planned && inEffect(event, nowMs)).length,
        scheduledClosureCount: full.filter((event) => event.planned && !inEffect(event, nowMs)).length,
        incidentCount: trip.events.filter((event) => event.type === "accidentsAndIncidents" && !event.fullClosure).length,
        alertCount: 0, // filled in below, once the alerts are tagged
        strip: { stops, spans, marks },
        trend: hourAgo ? tripTrend(drivenMiles, segmentOf, hourAgo) : null,
        nearbyCameras: [],
      };
    });

  // Alerts and message signs are known per Wausau route, not per stretch: a trip takes those of the routes it uses.
  const fromRoutes = (areas: string[]) => trips.filter((trip) => areas.some((id) => viaRoutes.get(trip.id)?.has(id))).map((trip) => trip.id);
  const base = (areas: string[]) => areas.filter((id) => !data.areas.some((area) => area.id === id && area.strip));
  const alerts = data.alerts.map((alert) => ({ ...alert, areas: [...base(alert.areas), ...fromRoutes(alert.areas)] }));
  for (const trip of trips) trip.alertCount = alerts.filter((alert) => alert.areas.includes(trip.id)).length;
  const retag = <T extends { id: number; areas: string[] }>(items: T[], map: Map<number, string[]>) =>
    items.map((item) => ({ ...item, areas: [...base(item.areas), ...(map.get(item.id) ?? [])] }));

  return {
    ...data,
    areas: [...data.areas.filter((area) => !area.strip), ...trips],
    segments: retag(data.segments, tags.segments).map((segment) =>
      partTags.has(segment.id) ? { ...segment, parts: { ...segment.parts, ...partTags.get(segment.id) } } : segment,
    ),
    events: retag(data.events, tags.events),
    cameras: retag(data.cameras, tags.cameras),
    alerts,
    signs: data.signs.map((sign) => ({ ...sign, areas: [...base(sign.areas), ...fromRoutes(sign.areas)] })),
  };
}
