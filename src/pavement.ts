import type { Segment } from "./types";

/**
 * What 511's pavement reading adds to its condition. A stretch 511 calls "Normal" can still read
 * damp, wet or wet near freezing; on a covered stretch the condition already says more, so those
 * are left out. The words are 511's own: the page never infers ice from them.
 */
export interface Pavement {
  /** 511's word, lower case ("damp", "wet near freezing"). */
  surface: string;
  miles: number;
  /** The reading itself names freezing, ice, frost, slush or snow. */
  icy: boolean;
}

const PLAIN = /^(dry|no report|unknown|not reported|n\/a)?$/;
// "Snow" since Dec. 2026: WisDOT lists "snow-covered" among the readings 511 gives a stretch.
const ICY = /freez|ice|icy|frost|slush|snow/;

/** Miles of normal-condition highway in an area by pavement reading, most miles first; under a mile is dropped. */
export function pavement(segments: Segment[], areaId: string): Pavement[] {
  const miles = new Map<string, number>();
  for (const segment of segments) {
    if (segment.condition !== "Normal" || !segment.areas.includes(areaId)) continue;
    const surface = (segment.surface ?? "").trim().toLowerCase();
    if (PLAIN.test(surface)) continue;
    miles.set(surface, (miles.get(surface) ?? 0) + segment.miles * (segment.share?.[areaId] ?? 1));
  }
  return [...miles]
    .map(([surface, total]) => ({ surface, miles: Math.round(total), icy: ICY.test(surface) }))
    .filter((item) => item.miles >= 1)
    .sort((a, b) => Number(b.icy) - Number(a.icy) || b.miles - a.miles);
}

/** "Wet near freezing on 12 mi" */
export const pavementWords = (item: Pavement) => `${item.surface.charAt(0).toUpperCase()}${item.surface.slice(1)} on ${item.miles} mi`;
