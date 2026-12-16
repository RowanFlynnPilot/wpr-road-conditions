import { describe, expect, it } from "vitest";
import { originOfId, tripAreaId, withOrigin } from "./origin";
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
  segments: [1, 2, 3].map((id) => ({ id, roadway: id === 3 ? "WI-97" : "US-51", areas: ["region", id === 3 ? "marshfield" : "north"], updated: 100 + id })),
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
