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

/** A part of a drive in words: 0.48 is "about half". Under a twentieth is not worth saying. */
export function shareWords(fraction: number): string | null {
  if (fraction < 0.05) return null;
  if (fraction < 0.17) return "a short stretch";
  if (fraction < 0.3) return "about a quarter";
  if (fraction < 0.42) return "about a third";
  if (fraction < 0.6) return "about half";
  if (fraction < 0.72) return "about two thirds";
  if (fraction < 0.9) return "most";
  return "all";
}

/**
 * One run in words. An area is counted in miles. A trip is counted in shares of the drive, because
 * 511's stretches run past a trip's ends and their miles would add up to more than the drive.
 */
export function frameWords(frame: Frame, shares: boolean): string {
  const worstFirst = [...RANKED].reverse().filter((c) => c !== "Normal");
  const reported = RANKED.reduce((sum, c) => sum + frame.miles[c], 0);
  if (reported < 0.05) return "no report";
  const bad = worstFirst.flatMap((c) => {
    if (!shares) return frame.miles[c] > 0.05 ? [`${Math.round(frame.miles[c])} mi ${c.toLowerCase()}`] : [];
    const words = shareWords(frame.miles[c] / reported);
    return words ? [`${words}${words === "a short stretch" ? "" : " of the drive"} ${c.toLowerCase()}`] : [];
  });
  return bad.length ? bad.join(", ") : "all normal";
}

/** The frame nearest a moment. */
export const nearest = (list: Frame[], t: number) => list.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
