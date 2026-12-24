import { CONDITION_ORDER, roadLabel } from "./conditions";
import type { Condition, Conditions } from "./types";

/** What a report changed from the one before it, while the page was open. */
export interface Fresh {
  /** How many stretches have a different condition. */
  stretches: number;
  /** Those stretches, for the map to mark. */
  ids: number[];
  /** What each of them was before. */
  was: Record<number, Condition>;
  /** Published areas (the county, the routes) whose worst condition is different. */
  areas: string[];
  /** The most serious change in words: "WIS 29 in Clark County: now partially covered". */
  lead: string | null;
}

const rank = (condition: Condition) => CONDITION_ORDER.indexOf(condition);

function words(now: Condition, before: Condition): string {
  if (now === "No Report") return "no longer reported";
  if (now === "Normal") return before === "No Report" ? "now normal" : "back to normal";
  if (now === "Travel Not Advised") return "travel not advised";
  return `now ${now.toLowerCase()}`;
}

export function whatChanged(was: Conditions, next: Conditions): Fresh {
  const before = new Map(was.segments.map((segment) => [segment.id, segment.condition]));
  const worst = new Map(was.areas.map((area) => [area.id, area.worst]));
  const changed = next.segments.filter((segment) => before.has(segment.id) && before.get(segment.id) !== segment.condition);
  // The change a driver most needs: the worst new condition, then the longest stretch.
  const first = [...changed].sort((a, b) => rank(a.condition) - rank(b.condition) || b.miles - a.miles)[0];
  return {
    stretches: changed.length,
    ids: changed.map((segment) => segment.id),
    was: Object.fromEntries(changed.map((segment) => [segment.id, before.get(segment.id)!])),
    areas: next.areas.filter((area) => worst.has(area.id) && worst.get(area.id) !== area.worst).map((area) => area.id),
    lead: first ? `${roadLabel(first.roadway)} in ${first.county} County: ${words(first.condition, before.get(first.id)!)}` : null,
  };
}

/**
 * The cards to mark "Just changed" in the data as the reader sees it. From another starting
 * town the route cards are trips, which the published report knows nothing of: a trip
 * changed when the worst condition among its stretches did.
 */
export function changedAreas(fresh: Fresh, shown: Conditions): string[] {
  const moved = new Set(fresh.ids);
  return shown.areas
    .filter((area) => {
      if (!area.id.startsWith("from:")) return fresh.areas.includes(area.id);
      const mine = shown.segments.filter((segment) => segment.areas.includes(area.id));
      if (!mine.some((segment) => moved.has(segment.id))) return false;
      const now = Math.min(...mine.map((segment) => rank(segment.condition)));
      const then = Math.min(...mine.map((segment) => rank(fresh.was[segment.id] ?? segment.condition)));
      return now !== then;
    })
    .map((area) => area.id);
}
