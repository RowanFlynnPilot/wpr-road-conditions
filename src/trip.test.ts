import { describe, expect, it } from "vitest";
import { departures, planTrip, tripFlags, tripFromHash, tripHash, tripTowns, turningPoint } from "./trip";
import type { Area, Hour, RoadEvent } from "./types";

const stop = (name: string, lat: number, lon: number, at: number) => ({ name, lat, lon, at, forecast: null });

function area(id: string, stops: ReturnType<typeof stop>[], spans: Area["strip"] extends infer S ? (S extends { spans: infer P } ? P : never) : never, marks: { kind: "event" | "camera"; id: number; at: number }[] = []): Area {
  return {
    id, group: "far", label: id, via: id.toUpperCase(), worst: "Normal", updated: 1,
    miles: { Normal: 0, "Partially Covered": 0, "Completely Covered": 0, "Travel Not Advised": 0, "No Report": 0 },
    closureCount: 0, closedNowCount: 0, scheduledClosureCount: 0, incidentCount: 0, alertCount: 0,
    strip: { stops, spans, marks },
  } as Area;
}

// Wausau in the middle; one route north, one south-west. Roughly real positions.
const WAUSAU = stop("Wausau", 44.96, -89.63, 0);
const north = area(
  "north",
  [WAUSAU, stop("Merrill", 45.18, -89.68, 0.3), stop("Minocqua", 45.87, -89.71, 1)],
  [
    { id: 1, from: 0, to: 0.3, condition: "Normal" },
    { id: 2, from: 0.3, to: 0.7, condition: "Completely Covered" },
    { id: 3, from: 0.7, to: 1, condition: "Partially Covered" },
  ],
  [{ kind: "event", id: 50, at: 0.5 }, { kind: "event", id: 51, at: 0.1 }, { kind: "camera", id: 50, at: 0.5 }],
);
const marshfield = area(
  "marshfield",
  [WAUSAU, stop("Marshfield", 44.67, -90.17, 1)],
  [{ id: 9, from: 0, to: 0.6, condition: "Partially Covered" }],
);
const AREAS = [north, marshfield];
const event = (id: number): RoadEvent =>
  ({ id, type: "accidentsAndIncidents", roadway: "US-51", description: "Crash", county: null, fullClosure: false, planned: false, window: null, lat: 0, lon: 0, areas: ["north"], updated: 1 }) as RoadEvent;
const hour = (t: number, temp: number): Hour => ({ t, temp, feels: temp, pop: 0, snow: 0, ice: 0, wind: null, gust: null, vis: null, wx: "clear", day: true });
const LEAVE = 1_000_000 * 3600; // on the hour

describe("planTrip", () => {
  it("chains routes through the town they share", () => {
    const trip = planTrip(AREAS, [], {}, "Marshfield", "Minocqua", LEAVE)!;
    expect(trip.legs.map((leg) => `${leg.from}>${leg.to}`)).toEqual(["Marshfield>Wausau", "Wausau>Merrill", "Merrill>Minocqua"]);
    expect(trip.legs.map((leg) => leg.area.id)).toEqual(["marshfield", "north", "north"]);
    expect(trip.miles).toBeGreaterThan(100);
    expect(trip.miles).toBeLessThan(140);
    expect(trip.arrive - trip.leave).toBeCloseTo((trip.miles / 58) * 3600, 3);
  });

  it("takes the worst reported condition and ignores unreported road", () => {
    const trip = planTrip(AREAS, [], {}, "Wausau", "Minocqua", LEAVE)!;
    expect(trip.legs[0]!.worst).toBe("Normal");
    expect(trip.legs[1]!.worst).toBe("Completely Covered");
    expect(trip.worst).toBe("Completely Covered");
    // Marshfield's report stops at 60% of the way: the leg is still "Partially Covered".
    expect(planTrip(AREAS, [], {}, "Wausau", "Marshfield", LEAVE)!.worst).toBe("Partially Covered");
  });

  it("flips a leg driven toward the start of its route", () => {
    const back = planTrip(AREAS, [], {}, "Minocqua", "Merrill", LEAVE)!.legs[0]!;
    // Outbound the covered stretch comes first after Merrill; inbound it comes last.
    expect(back.spans.map((span) => span.condition)).toEqual(["Partially Covered", "Completely Covered"]);
    expect(back.spans[0]!.from).toBeCloseTo(0);
    expect(back.spans.at(-1)!.to).toBeCloseTo(1);
    expect(back.segmentIds.sort()).toEqual([2, 3]);
  });

  it("lists only the events on the stretch driven, once", () => {
    const events = [event(50), event(51)];
    expect(planTrip(AREAS, events, {}, "Merrill", "Minocqua", LEAVE)!.events.map((e) => e.id)).toEqual([50]);
    expect(planTrip(AREAS, events, {}, "Wausau", "Minocqua", LEAVE)!.events.map((e) => e.id).sort()).toEqual([50, 51]);
  });

  it("reads the forecast hour each town is reached", () => {
    const forecasts = { Wausau: [hour(LEAVE, 20)], Merrill: [hour(LEAVE, 10), hour(LEAVE + 3600, 11)], Minocqua: [hour(LEAVE, 1)] };
    const trip = planTrip(AREAS, [], forecasts, "Wausau", "Minocqua", LEAVE + 1800)!;
    expect(trip.startWeather?.temp).toBe(20);
    expect(trip.legs[0]!.weather?.temp).toBe(10); // about 17 miles: still inside the first hour
    expect(trip.legs[1]!.weather).toBeNull(); // Minocqua's forecast has run out by then
  });

  it("has no trip from a town to itself or to one no route reaches", () => {
    expect(planTrip(AREAS, [], {}, "Wausau", "Wausau", LEAVE)).toBeNull();
    expect(planTrip(AREAS, [], {}, "Wausau", "Duluth", LEAVE)).toBeNull();
  });
});

describe("trip links", () => {
  const towns = tripTowns([...AREAS, area("fox", [stop("Stevens Point", 44.52, -89.57, 0), stop("Green Bay", 44.51, -88.01, 1)], [])]);
  it("lists Wausau first, then the rest by name", () => {
    expect(towns).toEqual(["Wausau", "Green Bay", "Marshfield", "Merrill", "Minocqua", "Stevens Point"]);
  });
  it("round-trips two towns through a link", () => {
    expect(tripHash("Stevens Point", "Green Bay")).toBe("trip=stevens-point:green-bay");
    expect(tripFromHash("#trip=stevens-point:green-bay", towns)).toEqual({ from: "Stevens Point", to: "Green Bay" });
  });
  it("ignores a route link, an unknown town and a trip to nowhere", () => {
    expect(tripFromHash("#north", towns)).toBeNull();
    expect(tripFromHash("#trip=wausau:duluth", towns)).toBeNull();
    expect(tripFromHash("#trip=wausau:wausau", towns)).toBeNull();
  });
});

describe("leaving at another hour", () => {
  // Snow in Minocqua from the sixth hour on; Wausau and Merrill stay dry.
  const forecast = (snowFrom: number | null) =>
    Array.from({ length: 30 }, (_, i) => ({ ...hour(LEAVE + i * 3600, 20), snow: snowFrom !== null && i >= snowFrom ? 0.4 : 0 }));
  const towns = { Wausau: forecast(null), Merrill: forecast(null), Minocqua: forecast(6) };
  const leaves = Array.from({ length: 12 }, (_, i) => LEAVE + i * 3600);

  it("reads each town's forecast at the hour it would be reached", () => {
    const list = departures(AREAS, towns, "Wausau", "Minocqua", leaves);
    expect(list).toHaveLength(12);
    // Minocqua is over an hour away: leaving at hour 4 arrives in hour 5, still dry; hour 5 arrives in the snow.
    expect(list.map((d) => d.snow > 0)).toEqual([false, false, false, false, false, true, true, true, true, true, true, true]);
  });

  it("finds when the snow arrives, or clears", () => {
    const arrives = turningPoint(departures(AREAS, towns, "Wausau", "Minocqua", leaves))!;
    expect(arrives.kind).toBe("arrives");
    expect(arrives.at.ahead).toBe(5);
    const ending = { ...towns, Minocqua: forecast(0).map((h, i) => (i >= 8 ? { ...h, snow: 0 } : h)) };
    const clears = turningPoint(departures(AREAS, ending, "Wausau", "Minocqua", leaves))!;
    expect(clears.kind).toBe("clears");
    expect(turningPoint(departures(AREAS, { ...towns, Minocqua: forecast(null) }, "Wausau", "Minocqua", leaves))).toBeNull();
  });

  it("flags darkness, a freeze on the way and strong gusts", () => {
    const at = (temp: number, day: boolean, gust: number | null = null) => Array.from({ length: 30 }, (_, i) => ({ ...hour(LEAVE + i * 3600, temp), day, gust }));
    const trip = planTrip(AREAS, [], { Wausau: at(35, true), Merrill: at(33, true), Minocqua: at(28, false, 40) }, "Wausau", "Minocqua", LEAVE)!;
    expect(tripFlags(trip, "Wausau")).toEqual([
      "It gets dark before you reach Minocqua.",
      "Temperatures fall to freezing by Minocqua: wet pavement can ice over.",
      "Gusts near 40 mph around Minocqua.",
    ]);
    const plain = planTrip(AREAS, [], { Wausau: at(20, true), Merrill: at(20, true), Minocqua: at(18, true) }, "Wausau", "Minocqua", LEAVE)!;
    expect(tripFlags(plain, "Wausau")).toEqual([]);
  });
});
