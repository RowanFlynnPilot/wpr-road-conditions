import type { Condition, Conditions, Segment } from "./types";

/** Best to worst, as the scraper numbers a stretch's condition in its history (config.CONDITIONS). */
export const RANKED: Condition[] = ["Normal", "Partially Covered", "Completely Covered", "Travel Not Advised"];
export const conditionOf = (rank: number | undefined): Condition => (rank === undefined || rank < 0 ? "No Report" : (RANKED[rank] ?? "No Report"));

export interface Frame {
  t: number;
  /** Each stretch's condition at that run. */
  ranks: Record<string, number>;
  /** Miles of the area's highways in each condition at that run. */
  miles: Record<Condition, number>;
}

/** Under this many hours of history there is nothing worth replaying. */
const MIN_SPAN_SECONDS = 2 * 3600;

/**
 * The runs of the last day as frames for the stretches counted (an area's, or a trip's), oldest first, or null when a replay would
 * show nothing: too little history, or every highway in the region normal the whole time.
 */
export function frames(history: Conditions["history"], segments: Segment[], counted: (segment: Segment) => boolean): Frame[] | null {
  const runs = (history ?? []).filter((entry) => entry.segments && Object.keys(entry.segments).length > 0);
  if (runs.length < 4 || runs.at(-1)!.t - runs[0]!.t < MIN_SPAN_SECONDS) return null;
  if (!runs.some((entry) => Object.values(entry.segments!).some((rank) => rank > 0))) return null;
  const mine = segments.filter(counted);
  return runs.map((entry) => {
    const miles: Record<Condition, number> = { Normal: 0, "Partially Covered": 0, "Completely Covered": 0, "Travel Not Advised": 0, "No Report": 0 };
    for (const segment of mine) miles[conditionOf(entry.segments![String(segment.id)])] += segment.miles;
    return { t: entry.t, ranks: entry.segments!, miles };
  });
}

/** The frame nearest a moment. */
export const nearest = (list: Frame[], t: number) => list.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
