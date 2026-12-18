import { frames } from "./replay";
import type { Condition, Conditions, SnowReport } from "./types";

const BAD: Condition[] = ["Travel Not Advised", "Completely Covered", "Partially Covered"];
/** Under this many miles off normal at the worst of it, the day is not worth a recap. */
const MIN_PEAK_MILES = 15;

export interface Recap {
  /** Each run of the last day: miles of highway in each condition, region-wide. */
  runs: { t: number; miles: Record<Condition, number>; bad: number }[];
  /** Miles 511 reports on in the region. */
  total: number;
  peak: { t: number; bad: number; covered: number };
  /** The first run of the day with real trouble, or null when the day began that way. */
  began: number | null;
  now: { bad: number; covered: number };
  /** Against the worst of it: "easing" once under 70% of the peak, "peak" within 10% of it. */
  phase: "peak" | "easing" | "between";
  crashes: number;
  closures: number;
  /** How far back the crash count reaches, unix. Null when under an hour: too short to quote. */
  countedSince: number | null;
  /** Deepest measured snow, most first. */
  deepest: SnowReport[];
}

/** The last day on the region's highways, or null when little happened or there is too little history. */
export function recap(data: Pick<Conditions, "history" | "segments" | "incidents" | "snowReports">, nowSec: number): Recap | null {
  const list = frames(data.history, data.segments, () => true);
  if (!list) return null;
  const runs = list.map((frame) => ({ t: frame.t, miles: frame.miles, bad: BAD.reduce((sum, c) => sum + frame.miles[c], 0) }));
  const covered = (run: (typeof runs)[number]) => run.miles["Travel Not Advised"] + run.miles["Completely Covered"];
  // On a tie the latest run wins: a plateau that is still going is "right now".
  const peak = runs.reduce((a, b) => (b.bad > a.bad || (b.bad === a.bad && covered(b) >= covered(a)) ? b : a));
  if (peak.bad < MIN_PEAK_MILES) return null;
  const last = runs.at(-1)!;
  const total = Math.max(...list.map((f) => BAD.reduce((sum, c) => sum + f.miles[c], 0) + f.miles.Normal));
  const start = runs.find((run) => run.bad >= MIN_PEAK_MILES)!;
  const log = data.incidents;
  const reach = log ? Math.max(log.since, nowSec - 86400) : null;
  const items = (log?.items ?? []).filter((item) => item.t >= nowSec - 86400);
  return {
    runs,
    total,
    peak: { t: peak.t, bad: peak.bad, covered: covered(peak) },
    began: start === runs[0] ? null : start.t,
    now: { bad: last.bad, covered: covered(last) },
    phase: last.bad >= peak.bad * 0.9 ? "peak" : last.bad <= peak.bad * 0.7 ? "easing" : "between",
    crashes: items.filter((item) => item.kind === "crash").length,
    closures: items.filter((item) => item.kind === "closure").length,
    countedSince: reach !== null && nowSec - reach >= 3600 ? reach : null,
    deepest: [...(data.snowReports ?? [])].sort((a, b) => b.inches - a.inches).slice(0, 3),
  };
}
