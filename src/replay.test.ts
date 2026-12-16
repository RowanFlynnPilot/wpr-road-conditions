import { describe, expect, it } from "vitest";
import { conditionOf, frames, nearest } from "./replay";
import type { Conditions, Segment } from "./types";

const segment = (id: number, miles: number, areas: string[]) => ({ id, miles, areas }) as Segment;
const SEGMENTS = [segment(1, 10, ["county", "north"]), segment(2, 30, ["north"]), segment(3, 5, ["south"])];
const run = (hoursAgo: number, ranks: Record<string, number>) => ({ t: 100_000 - hoursAgo * 3600, areas: {}, segments: ranks });
const HISTORY: Conditions["history"] = [
  run(4, { "1": 0, "2": 0, "3": 0 }),
  run(3, { "1": 1, "2": 0, "3": 0 }),
  run(2, { "1": 2, "2": 1, "3": -1 }),
  run(0, { "1": 3, "2": 2, "3": 0 }),
];

describe("replay frames", () => {
  it("counts an area's miles by condition at each run", () => {
    const list = frames(HISTORY, SEGMENTS, "north")!;
    expect(list).toHaveLength(4);
    expect(list[0]!.miles.Normal).toBe(40);
    expect(list[2]!.miles["Completely Covered"]).toBe(10);
    expect(list[2]!.miles["Partially Covered"]).toBe(30);
    expect(list[3]!.miles["Travel Not Advised"]).toBe(10);
  });

  it("offers nothing without enough history or when every road stayed normal", () => {
    expect(frames(HISTORY!.slice(2), SEGMENTS, "north")).toBeNull();
    expect(frames(HISTORY!.map((e) => ({ ...e, segments: { "1": 0, "2": 0, "3": 0 } })), SEGMENTS, "north")).toBeNull();
    expect(frames(undefined, SEGMENTS, "north")).toBeNull();
  });

  it("names conditions and finds the nearest run", () => {
    expect(conditionOf(-1)).toBe("No Report");
    expect(conditionOf(undefined)).toBe("No Report");
    expect(conditionOf(2)).toBe("Completely Covered");
    const list = frames(HISTORY, SEGMENTS, "north")!;
    expect(nearest(list, 100_000 - 2.4 * 3600).t).toBe(100_000 - 2 * 3600);
  });
});
