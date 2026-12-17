import { describe, expect, it } from "vitest";
import { conditionOf, frameWords, frames, nearest, shareWords } from "./replay";
import { measuredNear } from "./components/SnowGrid";
import type { SnowReport } from "./types";
import type { Conditions, Segment } from "./types";

const segment = (id: number, miles: number, areas: string[]) => ({ id, miles, areas }) as Segment;
const SEGMENTS = [segment(1, 10, ["county", "north"]), segment(2, 30, ["north"]), segment(3, 5, ["south"])];
const NORTH = (s: Segment) => s.areas.includes("north");
const run = (hoursAgo: number, ranks: Record<string, number>) => ({ t: 100_000 - hoursAgo * 3600, areas: {}, segments: ranks });
const HISTORY: Conditions["history"] = [
  run(4, { "1": 0, "2": 0, "3": 0 }),
  run(3, { "1": 1, "2": 0, "3": 0 }),
  run(2, { "1": 2, "2": 1, "3": -1 }),
  run(0, { "1": 3, "2": 2, "3": 0 }),
];

describe("replay frames", () => {
  it("counts an area's miles by condition at each run", () => {
    const list = frames(HISTORY, SEGMENTS, NORTH)!;
    expect(list).toHaveLength(4);
    expect(list[0]!.miles.Normal).toBe(40);
    expect(list[2]!.miles["Completely Covered"]).toBe(10);
    expect(list[2]!.miles["Partially Covered"]).toBe(30);
    expect(list[3]!.miles["Travel Not Advised"]).toBe(10);
  });

  it("counts only a trip's stretches when given them", () => {
    const list = frames(HISTORY, SEGMENTS, (s) => s.id === 2)!;
    expect(list[3]!.miles["Completely Covered"]).toBe(30);
    expect(list[3]!.miles["Travel Not Advised"]).toBe(0);
  });

  it("offers nothing without enough history or when every road stayed normal", () => {
    expect(frames(HISTORY!.slice(2), SEGMENTS, NORTH)).toBeNull();
    expect(frames(HISTORY!.map((e) => ({ ...e, segments: { "1": 0, "2": 0, "3": 0 } })), SEGMENTS, NORTH)).toBeNull();
    expect(frames(undefined, SEGMENTS, NORTH)).toBeNull();
  });

  it("names conditions and finds the nearest run", () => {
    expect(conditionOf(-1)).toBe("No Report");
    expect(conditionOf(undefined)).toBe("No Report");
    expect(conditionOf(2)).toBe("Completely Covered");
    const list = frames(HISTORY, SEGMENTS, NORTH)!;
    expect(nearest(list, 100_000 - 2.4 * 3600).t).toBe(100_000 - 2 * 3600);
  });
});

import { when } from "./conditions";
import { shortList } from "./components/SnowGrid";

describe("wording and the short town list", () => {
  it("names the night a midnight ends, never the ambiguous day", () => {
    // Wed Dec 16, 2026, 6 p.m. Central.
    const now = Date.UTC(2026, 11, 17, 0, 0);
    expect(when(Date.UTC(2026, 11, 17, 6, 0) / 1000, now)).toBe("midnight tonight");
    expect(when(Date.UTC(2026, 11, 18, 6, 0) / 1000, now)).toBe("midnight Thursday night");
    expect(when(Date.UTC(2026, 11, 17, 7, 0) / 1000, now)).toBe("1 a.m. Thursday");
  });

  it("keeps the route's towns, the charted town and Wausau, in order", () => {
    const every = ["Minocqua", "Tomahawk", "Merrill", "Antigo", "Wausau", "Mosinee", "Stevens Point", "Portage", "Madison"];
    expect(shortList(every, ["Wausau", "Merrill", "Tomahawk", "Minocqua"], "Antigo")).toEqual(["Minocqua", "Tomahawk", "Merrill", "Antigo", "Wausau"]);
    // No route on screen: a spread from north to south that still holds the charted town.
    const spread = shortList(every, [], "Mosinee");
    expect(spread).toContain("Mosinee");
    expect(spread[0]).toBe("Minocqua");
    expect(spread.at(-1)).toBe("Madison");
    expect(spread.length).toBeLessThan(every.length);
  });
});

describe("replay words", () => {
  it("counts an area in miles and a trip in shares of the drive", () => {
    const last = frames(HISTORY, SEGMENTS, NORTH)!.at(-1)!;
    expect(frameWords(last, false)).toBe("10 mi travel not advised, 30 mi completely covered");
    expect(frameWords(last, true)).toBe("about a quarter of the drive travel not advised, most of the drive completely covered");
  });

  it("says all normal, and no report when nothing is reported", () => {
    const list = frames(HISTORY, SEGMENTS, NORTH)!;
    expect(frameWords(list[0]!, true)).toBe("all normal");
    expect(frameWords(frames(HISTORY, SEGMENTS, (s) => s.id === 3)![2]!, true)).toBe("no report");
  });

  it("leaves out a sliver and never says miles for a share", () => {
    expect(shareWords(0.03)).toBeNull();
    expect(shareWords(0.1)).toBe("a short stretch");
    expect(shareWords(0.5)).toBe("about half");
    expect(shareWords(1)).toBe("all");
  });
});

describe("measured snow near a town", () => {
  const report = (lat: number, lon: number, at: number, inches: number) => ({ lat, lon, at, inches, place: "", county: "", source: "" }) as SnowReport;
  const WAUSAU = { lat: 44.96, lon: -89.63 };

  it("takes the latest report within six miles", () => {
    const reports = [report(44.98, -89.65, 100, 2.1), report(44.95, -89.6, 200, 3.4), report(45.18, -89.68, 300, 6)];
    expect(measuredNear(WAUSAU, reports)!.inches).toBe(3.4);
  });

  it("is undefined with nothing near, or no place", () => {
    expect(measuredNear(WAUSAU, [report(45.18, -89.68, 300, 6)])).toBeUndefined();
    expect(measuredNear(undefined, [report(44.96, -89.63, 300, 6)])).toBeUndefined();
  });
});
