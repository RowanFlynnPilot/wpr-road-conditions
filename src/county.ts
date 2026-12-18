import { COUNTIES } from "./assets/counties";
import type { Alert, Hour } from "./types";

/** Even-odd test of a point against one ring of [lon, lat] pairs. */
function inRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as [number, number];
    const [xj, yj] = ring[j] as [number, number];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Which of the ten covered counties a point is in, or null outside them (Madison, Green Bay). */
export function countyAt(lat: number, lon: number): string | null {
  for (const feature of COUNTIES.features) {
    const shape = feature.geometry;
    const polygons = shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates;
    if (polygons.some((rings) => rings.filter((ring) => inRing(lon, lat, ring)).length % 2 === 1)) return feature.properties.name;
  }
  return null;
}

/** An alert over the charted town, as hour columns: from (inclusive) to (exclusive). */
export interface AlertSpan {
  event: string;
  warning: boolean;
  from: number;
  to: number;
  ends: number;
}

export function alertSpans(alerts: Alert[], county: string | null, hours: Hour[]): AlertSpan[] {
  if (!county) return [];
  return alerts
    .filter((alert) => alert.counties.includes(county))
    .map((alert) => {
      const starts = alert.starts ? Date.parse(alert.starts) / 1000 : -Infinity;
      const ends = Date.parse(alert.ends) / 1000;
      const from = hours.findIndex((h) => h.t + 3600 > starts);
      const past = hours.findIndex((h) => h.t >= ends);
      return { event: alert.event, warning: /Warning$/.test(alert.event), from, to: past < 0 ? hours.length : past, ends };
    })
    .filter((span) => span.from >= 0 && span.to > span.from)
    // Warnings are drawn last, on top of a watch or advisory they overlap.
    .sort((a, b) => Number(a.warning) - Number(b.warning));
}
