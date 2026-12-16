import { describe, expect, it } from "vitest";
import { crowdedNames } from "./components/Strip";
import { verdict } from "./conditions";
import { originOfId, tripAreaId, tripTrend, withOrigin } from "./origin";
import type { Area, Conditions } from "./types";

const stop = (name: string, lat: number, lon: number, at: number) => ({ name, lat, lon, at, forecast: null });
const none = { Normal: 0, "Partially Covered": 0, "Completely Covered": 0, "Travel Not Advised": 0, "No Report": 0 };
const area = (id: string, strip: Area["strip"]): Area =>
  ({ id, group: strip ? "far" : "area", label: id, via: id === "north" ? "US 51" : "WIS 29 · WIS 97", worst: "Normal", updated: 1, miles: none,
     closureCount: 0, closedNowCount: 0, scheduledClosureCount: 0, incidentCount: 0, alertCount: 0, strip }) as Area;

const WAUSAU = stop("Wausau", 44.96, -89.63, 0);
const data = {
  generatedAt: 1_800_000_000,
  areas: [
    area("county", null),
    area("north", {
      stops: [WAUSAU, stop("Merrill", 45.18, -89.68, 0.3), stop("Minocqua", 45.87, -89.71, 1)],
      spans: [{ id: 1, from: 0, to: 0.5, condition: "Normal" }, { id: 2, from: 0.5, to: 1, condition: "Completely Covered" }],
      marks: [{ kind: "camera", id: 7, at: 0.3 }, { kind: "event", id: 9, at: 0.8 }],
    }),
    area("marshfield", {
      stops: [WAUSAU, stop("Marshfield", 44.67, -90.17, 1)],
      spans: [{ id: 3, from: 0, to: 1, condition: "Partially Covered" }],
      marks: [],
    }),
    // A town joined to the rest only by a long way round.
    area("rapids", { stops: [WAUSAU, stop("Wisconsin Rapids", 44.38, -89.82, 1)], spans: [], marks: [] }),
  ],
  segments: [1, 2, 3].map((id) => ({
    id, roadway: id === 3 ? "WI-97" : "US-51", areas: ["region", id === 3 ? "marshfield" : "north"], updated: 100 + id,
    // Stretch 1 runs from Wausau through Merrill and on north, in a straight line.
    lines: id === 1 ? [[[44.96, -89.63], [45.18, -89.68], [45.4, -89.69]]] : [],
  })),
  events: [{ id: 9, areas: ["north"], type: "closures", fullClosure: true, planned: false }],
  cameras: [{ id: 7, areas: ["north"] }],
  alerts: [{ id: "a", areas: ["county", "north"] }],
  signs: [{ id: "s", areas: ["marshfield"] }],
} as unknown as Conditions;

describe("withOrigin", () => {
  it("leaves the data alone from Wausau or an unknown town", () => {
    expect(withOrigin(data, "Wausau")).toBe(data);
    expect(withOrigin(data, "Nowhere")).toBe(data);
  });

  const seen = withOrigin(data, "Marshfield");
  const ids = seen.areas.map((a) => a.id);

  it("keeps the county and makes a card per sensible destination, nearest first", () => {
    expect(ids).toEqual(["county", tripAreaId("Marshfield", "Wausau"), tripAreaId("Marshfield", "Minocqua")]);
  });

  it("offers no trip that only exists as a long way round", () => {
    expect(ids).not.toContain(tripAreaId("Marshfield", "Wisconsin Rapids"));
  });

  it("builds a strip in driving order with the worst condition and events along it", () => {
    const trip = seen.areas.at(-1)!;
    expect(trip.strip!.stops.map((s) => s.name)).toEqual(["Marshfield", "Wausau", "Merrill", "Minocqua"]);
    expect(trip.strip!.stops[0]!.at).toBe(0);
    expect(trip.strip!.stops.at(-1)!.at).toBeCloseTo(1);
    expect(trip.worst).toBe("Completely Covered");
    expect(trip.closureCount).toBe(1);
    expect(trip.alertCount).toBe(1);
    expect(new Set(trip.strip!.spans.map((s) => s.id)).size).toBe(trip.strip!.spans.length);
    expect(trip.label).toMatch(/ to Minocqua$/);
    expect(trip.via).toBe("WIS 97 · US 51"); // the highways driven, in order
  });

  it("tags stretches, cameras, events, alerts and signs with the trips that use them", () => {
    const far = tripAreaId("Marshfield", "Minocqua");
    const near = tripAreaId("Marshfield", "Wausau");
    expect(seen.segments.find((s) => s.id === 3)!.areas).toEqual(["region", near, far]);
    expect(seen.segments.find((s) => s.id === 2)!.areas).toEqual(["region", far]);
    expect(seen.cameras[0]!.areas).toEqual([far]);
    expect(seen.events[0]!.areas).toEqual([far]);
    expect(seen.alerts[0]!.areas).toEqual(["county", far]);
    expect(seen.signs[0]!.areas).toEqual([near, far]);
  });

  it("reads the starting town back out of a card id", () => {
    expect(originOfId("from:marshfield:green-bay", ["Wausau", "Marshfield"])).toBe("Marshfield");
    expect(originOfId("north", ["Wausau", "Marshfield"])).toBeNull();
  });
});

describe("connector routes", () => {
  const link = { ...area("marshfield-rapids", { stops: [stop("Marshfield", 44.67, -90.17, 0), stop("Wisconsin Rapids", 44.38, -89.82, 1)], spans: [], marks: [] }), group: "link" } as Area;
  const linked = { ...data, areas: [...data.areas, link] } as Conditions;

  it("have no card from Wausau", () => {
    expect(withOrigin(linked, "Wausau").areas.map((a) => a.id)).toEqual(["county", "north", "marshfield", "rapids"]);
  });

  it("make the direct trip possible from another town, and are never a card themselves", () => {
    const ids = withOrigin(linked, "Marshfield").areas.map((a) => a.id);
    expect(ids).toContain(tripAreaId("Marshfield", "Wisconsin Rapids"));
    expect(ids).not.toContain("marshfield-rapids");
  });
});

describe("tripTrend", () => {
  const segments = new Map([[1, { condition: "Normal" }], [2, { condition: "Completely Covered" }]] as const);
  const driven = new Map([[1, 20], [2, 30]]);

  it("says worse when the worst condition on the trip has risen", () => {
    expect(tripTrend(driven, segments, { 1: 0, 2: 1 })).toBe("worse");
  });
  it("says better when it has eased", () => {
    expect(tripTrend(driven, segments, { 1: 0, 2: 3 })).toBe("better");
  });
  it("says nothing when little changed or there is no past to compare", () => {
    expect(tripTrend(driven, segments, { 1: 0, 2: 2 })).toBeNull();
    expect(tripTrend(driven, segments, {})).toBeNull();
  });
  it("compares miles when the worst condition is the same", () => {
    // Stretch 1 was also covered an hour ago: 20 fewer bad miles now.
    expect(tripTrend(driven, segments, { 1: 2, 2: 2 })).toBe("better");
  });
});

describe("crowdedNames", () => {
  it("drops a middle town whose name would sit on its neighbour's", () => {
    const stops = [{ name: "A", at: 0 }, { name: "B", at: 0.07 }, { name: "C", at: 0.3 }, { name: "D", at: 0.95 }, { name: "E", at: 1 }];
    expect([...crowdedNames(stops)]).toEqual(["B", "D"]);
  });
});

describe("verdict from another town", () => {
  it("names the trips by where they go", () => {
    const trips = withOrigin(data, "Marshfield").areas;
    expect(verdict(trips, [], null, 0).headline).toBe("Snow covers parts of the drive to Minocqua.");
  });
  it("does not call trouble off the trips 'neighboring counties'", () => {
    const calm = withOrigin(data, "Marshfield").areas.map((a) => ({ ...a, worst: "Normal" as const }));
    const region = { ...area("region", null), worst: "Partially Covered" as const };
    expect(verdict([...calm, region], [], null, 0).headline).toBe("Slippery stretches on highways elsewhere in the region.");
    const home = data.areas.map((a) => ({ ...a, worst: "Normal" as const }));
    expect(verdict([...home, region], [], null, 0).headline).toBe("Slippery stretches on highways in neighboring counties.");
  });
});

describe("a trip that ends inside a stretch", () => {
  const part = (origin: string, to: string) => {
    const id = tripAreaId(origin, to);
    return withOrigin(data, origin).segments.find((s) => s.id === 1)!.parts?.[id];
  };
  it("lights only the part driven", () => {
    const lit = part("Merrill", "Wausau")!;
    expect(lit).toHaveLength(1);
    expect(Math.max(...lit[0]!.map((p) => p[0]))).toBeCloseTo(45.18, 2);
    expect(Math.min(...lit[0]!.map((p) => p[0]))).toBeCloseTo(44.96, 2);
  });
  it("lights all of a stretch two legs share at a town", () => {
    expect(part("Marshfield", "Minocqua")).toBeUndefined();
  });
});

describe("verdict snow line", () => {
  const hour = (t: number, snow: number) => ({ t, snow, ice: 0 }) as never;
  const calm = [{ ...area("county", null), worst: "Normal" as const }];
  it("names the town whose forecast it is reading", () => {
    const outlook = Array.from({ length: 36 }, (_, i) => hour(3600 * (i + 1), i === 30 ? 0.3 : 0));
    expect(verdict(calm, [], outlook, 0, "Marshfield").detail).toContain("Next snow in the Marshfield forecast");
    expect(verdict(calm, [], outlook, 0).detail).toContain("Next snow in the Wausau forecast");
  });
});
