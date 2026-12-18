import type { Hour } from "./types";

const HOUR_OF_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" });
const WEEKDAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" });
const localHour = (unix: number) => Number(HOUR_OF_DAY.format(unix * 1000));
const isWeekend = (unix: number) => ["Sat", "Sun"].includes(WEEKDAY.format(unix * 1000));

/** The hours most people drive to and from work, and on a weekend the middle of the morning and afternoon. */
const WORKDAY = [
  { hour: 7, kind: "morning" as const },
  { hour: 17, kind: "evening" as const },
];
const WEEKEND = [
  { hour: 9, kind: "weekend-morning" as const },
  { hour: 15, kind: "weekend-afternoon" as const },
];
const WET = 0.05;

export interface Commute {
  kind: "morning" | "evening" | "weekend-morning" | "weekend-afternoon";
  t: number;
  /** Heaviest snowfall at that hour along the route, inches an hour. */
  snow: number;
  ice: boolean;
  /** Most new snow forecast between now and then at any town on the route, inches. */
  fresh: number;
  /** The town that gets it. */
  freshTown: string;
  temp: number;
  feels: number;
  gust: number | null;
  vis: number | null;
  dark: boolean;
  flags: string[];
}

/**
 * What the weather forecast says about a stretch of hours on the road, beyond snow falling:
 * drifting, wind chill, poor visibility. `where` finishes the sentence ("around Merrill", "on this route").
 */
export function weatherFlags(hours: Hour[], where: string): string[] {
  if (hours.length === 0) return [];
  const flags: string[] = [];
  const gust = Math.max(0, ...hours.map((h) => h.gust ?? 0));
  const snowing = hours.some((h) => h.snow >= WET);
  if (gust >= 35) flags.push(`Gusts near ${gust} mph ${where}${snowing ? ": blowing snow can cut visibility" : ""}.`);
  else if (gust >= 25 && snowing) flags.push(`Gusts near ${gust} mph with snow ${where}: expect blowing and drifting on open stretches.`);
  const feels = Math.min(...hours.map((h) => h.feels));
  if (feels <= -20) flags.push(`Wind chill near ${feels}° ${where}: exposed skin can freeze in about half an hour. Carry warm clothes in case you are stranded.`);
  else if (feels <= -10) flags.push(`Wind chill near ${feels}° ${where}: carry warm clothes in case you are stranded.`);
  const vis = Math.min(...hours.map((h) => h.vis ?? 99));
  if (vis < 1) flags.push(`Visibility under a mile is forecast ${where}.`);
  return flags;
}

/**
 * The next two drive times (7 a.m. and 5 p.m. on a weekday, 9 a.m. and 3 p.m. on a weekend) and the forecast for them along a route's
 * towns. Weather only: nobody forecasts the roads. `towns` maps each town on the route to its hours.
 */
export function commutes(towns: Record<string, Hour[]>, nowSec: number): Commute[] {
  const names = Object.keys(towns).filter((name) => towns[name]!.length > 0);
  if (names.length === 0) return [];
  const slots = towns[names[0]!]!
    .filter((h) => h.t > nowSec)
    .flatMap((h) => (isWeekend(h.t) ? WEEKEND : WORKDAY).filter((d) => d.hour === localHour(h.t)).map((d) => ({ t: h.t, kind: d.kind })))
    .slice(0, 2);
  return slots.flatMap((slot) => {
    const met = names.flatMap((name) => towns[name]!.filter((h) => h.t === slot.t));
    if (met.length === 0) return [];
    const fresh = names
      .map((name) => ({ name, inches: towns[name]!.filter((h) => h.t + 3600 > nowSec && h.t < slot.t).reduce((sum, h) => sum + h.snow, 0) }))
      .reduce((a, b) => (b.inches > a.inches ? b : a));
    const gusts = met.flatMap((h) => (h.gust === null ? [] : [h.gust]));
    const sights = met.flatMap((h) => (h.vis === null ? [] : [h.vis]));
    return [{
      ...slot,
      snow: Math.max(...met.map((h) => h.snow)),
      ice: met.some((h) => h.ice > 0 || h.wx === "ice"),
      fresh: fresh.inches,
      freshTown: fresh.name,
      temp: Math.min(...met.map((h) => h.temp)),
      feels: Math.min(...met.map((h) => h.feels)),
      gust: gusts.length ? Math.max(...gusts) : null,
      vis: sights.length ? Math.min(...sights) : null,
      dark: met.some((h) => !h.day),
      flags: weatherFlags(met, "on this drive"),
    }];
  });
}

/** One commute in a few words, worst news first. */
export function commuteWords(c: Commute): string {
  if (c.ice) return "Ice possible";
  if (c.snow >= 0.5) return "Heavy snow falling";
  if (c.snow >= WET) return "Snow falling";
  if (c.fresh >= 1) return "Dry by then, after new snow";
  return "No snow in the forecast";
}
