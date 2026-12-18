import { describe, expect, it } from "vitest";
import { conditionOf, frameWords, frames, nearest, shareWords } from "./replay";
import { measuredNear } from "./components/SnowGrid";
import type { Hour, SnowReport } from "./types";
import { recap } from "./recap";
import { commuteWords, commutes, weatherFlags } from "./commute";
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

describe("the last day's recap", () => {
  const big = [segment(1, 100, ["region"]), segment(2, 300, ["region"])];
  const day = (incidents?: Conditions["incidents"]) => ({ history: HISTORY, segments: big, incidents, snowReports: [] });

  it("finds the worst run, when trouble began and how it stands now", () => {
    const r = recap(day(), 100_000)!;
    expect(r.total).toBe(400);
    expect(r.peak).toEqual({ t: 100_000, bad: 400, covered: 400 });
    expect(r.began).toBe(100_000 - 3 * 3600);
    expect(r.phase).toBe("peak");
  });

  it("says easing once well under the peak", () => {
    const history = [...HISTORY!, run(-1, { "1": 0, "2": 0 }), run(-2, { "1": 1, "2": 0 })];
    const r = recap({ ...day(), history }, 100_000 + 2 * 3600)!;
    expect(r.peak.t).toBe(100_000);
    expect(r.now.bad).toBe(100);
    expect(r.phase).toBe("easing");
  });

  it("counts crashes only as far back as the log reaches, and not at all under an hour", () => {
    const items = [
      { id: 1, t: 99_000, kind: "crash" as const, roadway: "US-51", county: null },
      { id: 2, t: 99_500, kind: "closure" as const, roadway: "WI-29", county: null },
    ];
    const r = recap(day({ since: 90_000, items }), 100_000)!;
    expect([r.crashes, r.closures, r.countedSince]).toEqual([1, 1, 90_000]);
    expect(recap(day({ since: 99_000, items }), 100_000)!.countedSince).toBeNull();
  });

  it("is null on a quiet day", () => {
    expect(recap({ ...day(), segments: [segment(1, 5, ["region"])] }, 100_000)).toBeNull();
  });
});

describe("commutes", () => {
  // Thursday, Dec 17, 2026, noon Central is 18:00 UTC.
  const NOON = Date.UTC(2026, 11, 17, 18) / 1000;
  const hour = (i: number, more: Partial<Hour> = {}): Hour => ({ t: NOON + i * 3600, temp: 20, feels: 12, pop: 0, snow: 0, ice: 0, wind: 5, gust: 10, vis: 10, wx: "cloudy", day: true, ...more });
  const calm = Array.from({ length: 48 }, (_, i) => hour(i));

  it("picks the next two weekday drive times in Central time", () => {
    const list = commutes({ Wausau: calm }, NOON + 60);
    expect(list.map((c) => [c.kind, (c.t - NOON) / 3600])).toEqual([["evening", 5], ["morning", 19]]);
    expect(commuteWords(list[0]!)).toBe("No snow in the forecast");
  });

  it("takes the worst of the route's towns and adds up the snow before then", () => {
    const north = calm.map((h, i) => (i >= 2 && i <= 5 ? { ...h, snow: 0.6, gust: 28, feels: -22 } : h));
    const evening = commutes({ Wausau: calm, Minocqua: north }, NOON + 60)[0]!;
    expect(evening.snow).toBe(0.6);
    expect(evening.fresh).toBeCloseTo(1.8);
    expect(evening.freshTown).toBe("Minocqua");
    expect(commuteWords(evening)).toBe("Heavy snow falling");
    expect(evening.flags[0]).toMatch(/Gusts near 28 mph with snow on this drive/);
    expect(evening.flags[1]).toMatch(/Wind chill near -22° on this drive: exposed skin/);
  });

  it("turns to mid-morning and mid-afternoon on a weekend, and says nothing on a calm, mild hour", () => {
    const friday = commutes({ Wausau: calm }, NOON + 30 * 3600); // Friday 6 p.m.: Saturday is next
    expect(friday.map((c) => [c.kind, (c.t - NOON) / 3600])).toEqual([["weekend-morning", 45]]);
    expect(weatherFlags([hour(0)], "on this drive")).toEqual([]);
  });
});

describe("the headline's slippery line", () => {
  const area = (id: string, worst: string) => ({ id, label: id, worst }) as unknown as import("./types").Area;
  const say = async (...areas: import("./types").Area[]) => (await import("./conditions")).verdict(areas, [], null, 0).headline;

  it("says in the county and on a highway", async () => {
    expect(await say(area("county", "Partially Covered"), area("antigo", "Partially Covered"))).toBe("Slippery stretches in Marathon County and on WIS 52 to Antigo.");
    expect(await say(area("county", "Partially Covered"), area("north", "Normal"))).toBe("Slippery stretches in Marathon County.");
    expect(await say(area("north", "Partially Covered"), area("antigo", "Partially Covered"))).toBe("Slippery stretches on US 51 north and WIS 52 to Antigo.");
  });
});

describe("a past moment", () => {
  it("names yesterday, and the weekday before that", async () => {
    const { whenPast } = await import("./conditions");
    const now = Date.UTC(2026, 11, 18, 3, 30); // Thursday 9:30 p.m. Central
    expect(whenPast(now / 1000 - 3600, now)).toBe("8:30 p.m.");
    expect(whenPast(now / 1000 - 23 * 3600, now)).toBe("10:30 p.m. yesterday");
    expect(whenPast(now / 1000 - 47 * 3600, now)).toBe("10:30 p.m. Tuesday");
  });
});

describe("the forecast chart's alert hours", () => {
  it("places a town in its county and marks the hours an alert covers it", async () => {
    const { alertSpans, countyAt } = await import("./county");
    expect(countyAt(44.9591, -89.6301)).toBe("Marathon"); // Wausau
    expect(countyAt(43.0731, -89.4012)).toBeNull(); // Madison, outside the ten counties
    const start = Date.UTC(2026, 11, 18, 0, 0) / 1000;
    const hours = Array.from({ length: 12 }, (_, i) => ({ t: start + i * 3600 })) as never;
    const iso = (h: number) => new Date((start + h * 3600) * 1000).toISOString();
    const alert = { event: "Winter Storm Warning", counties: ["Marathon"], starts: iso(3), ends: iso(8) } as never;
    expect(alertSpans([alert], "Marathon", hours)).toMatchObject([{ from: 3, to: 8, warning: true }]);
    expect(alertSpans([alert], "Portage", hours)).toEqual([]);
    expect(alertSpans([alert], null, hours)).toEqual([]);
    // No start kept (older data): in effect from the first hour; an end past the chart runs to its edge.
    const open = { event: "Winter Weather Advisory", counties: ["Marathon"], ends: iso(40) } as never;
    expect(alertSpans([open], "Marathon", hours)).toMatchObject([{ from: 0, to: 12, warning: false }]);
  });
});

describe("the basemap style", () => {
  it("drops street names and the page's own towns, and keeps other places", async () => {
    const { restyle } = await import("./basemapStyle");
    const style = {
      layers: [
        { id: "background", type: "background", paint: { "background-color": "#fff" } },
        { id: "highway-name-major", type: "symbol" },
        { id: "label_town", type: "symbol", filter: ["==", "class", "town"] },
      ],
    };
    const out = restyle(style, ["Wausau"]);
    expect(out.layers.map((l) => l.id)).toEqual(["background", "label_town"]);
    expect(out.layers[0]!.paint!["background-color"]).toBe("#f3eee3");
    expect(JSON.stringify(out.layers[1]!.filter)).toContain("Wausau");
  });
});
