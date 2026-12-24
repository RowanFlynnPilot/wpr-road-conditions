import { describe, expect, it } from "vitest";
import { changedAreas, whatChanged } from "./fresh";
import type { Conditions } from "./types";

const report = (conditions: Record<number, string>, worst: Record<string, string>, tags: Record<number, string[]> = {}) =>
  ({
    segments: Object.entries(conditions).map(([id, condition]) => ({
      id: Number(id),
      roadway: id === "1" ? "WI-29" : "US-51",
      county: id === "1" ? "Clark" : "Lincoln",
      condition,
      miles: 10,
      areas: tags[Number(id)] ?? [],
    })),
    areas: Object.entries(worst).map(([id, w]) => ({ id, worst: w })),
  }) as unknown as Conditions;

describe("whatChanged", () => {
  it("names the most serious change and counts the rest", () => {
    const fresh = whatChanged(
      report({ 1: "Normal", 2: "Partially Covered", 3: "Normal" }, { west: "Normal", north: "Partially Covered" }),
      report({ 1: "Completely Covered", 2: "Normal", 3: "Normal" }, { west: "Completely Covered", north: "Normal" }),
    );
    expect(fresh.stretches).toBe(2);
    expect(fresh.ids).toEqual([1, 2]);
    expect(fresh.lead).toBe("WIS 29 in Clark County: now completely covered");
    expect(fresh.areas).toEqual(["west", "north"]);
    expect(fresh.changes.map((change) => change.text)).toEqual(["WIS 29 in Clark County: now completely covered", "US 51 in Lincoln County: back to normal"]);
  });

  it("says a road is back to normal, and nothing when nothing moved", () => {
    const calm = report({ 2: "Normal" }, { north: "Normal" });
    expect(whatChanged(report({ 2: "Partially Covered" }, { north: "Partially Covered" }), calm).lead).toBe("US 51 in Lincoln County: back to normal");
    expect(whatChanged(calm, calm)).toMatchObject({ stretches: 0, lead: null, areas: [] });
  });
});

describe("whatChanged, one highway in one county", () => {
  it("puts stretches that changed the same way on one line", () => {
    const fresh = whatChanged(report({ 2: "Normal", 3: "Normal", 4: "Normal" }, {}), report({ 2: "Partially Covered", 3: "Partially Covered", 4: "Normal" }, {}));
    expect(fresh.stretches).toBe(2);
    expect(fresh.changes).toEqual([{ id: 2, text: "US 51 in Lincoln County: now partially covered · 2 stretches" }]);
  });
});

describe("changedAreas", () => {
  it("marks a trip only when its worst condition moved", () => {
    const tags = { 1: ["from:a:b", "from:a:c"], 2: ["from:a:c"] };
    const was = report({ 1: "Normal", 2: "Completely Covered" }, {}, tags);
    const shown = report({ 1: "Partially Covered", 2: "Completely Covered" }, { "from:a:b": "Partially Covered", "from:a:c": "Completely Covered", county: "Normal" }, tags);
    expect(changedAreas(whatChanged(was, shown), shown)).toEqual(["from:a:b"]);
  });
});
