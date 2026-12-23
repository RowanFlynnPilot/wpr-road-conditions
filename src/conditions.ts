import type { Area, Condition, Hour, RoadEvent, Wx } from "./types";

// Worst first. Colors follow 511 Wisconsin's own map legend so readers see one system.
export const CONDITION_ORDER: Condition[] = [
  "Travel Not Advised",
  "Completely Covered",
  "Partially Covered",
  "Normal",
  "No Report",
];

export const CONDITION_COLOR: Record<Condition, string> = {
  Normal: "#23734A",
  "Partially Covered": "#2A63BD",
  "Completely Covered": "#C2328C",
  "Travel Not Advised": "#141414",
  "No Report": "#9A9A94",
};

// Text color that passes WCAG AA on each condition color.
export const CONDITION_TEXT: Record<Condition, string> = {
  Normal: "#fff",
  "Partially Covered": "#fff",
  "Completely Covered": "#fff",
  "Travel Not Advised": "#fff",
  "No Report": "#1f2a28",
};

export const EVENT_LABEL: Record<string, string> = {
  accidentsAndIncidents: "Crash or incident",
  closures: "Lane or ramp closure",
  roadwork: "Roadwork",
  specialEvents: "Special event",
};

// Crashes and unplanned full closures need attention now. Scheduled roadwork, even a
// full closure, is background: it is often overnight-only and its description says when.
export const isUrgent = (event: RoadEvent) =>
  !event.planned && (event.fullClosure || event.type === "accidentsAndIncidents");

/** Scheduled work whose posted hours include this moment. */
export const inEffect = (event: RoadEvent, nowMs: number) =>
  event.window !== null && event.window.start * 1000 <= nowMs && nowMs < event.window.end * 1000;

/** "In effect until 4 a.m." / "Starts 8:30 p.m." / "Starts 6 a.m. Monday"; null when 511 gives no hours. */
export function windowText(event: RoadEvent, nowMs: number): string | null {
  if (!event.window) return null;
  // On the hour reads "4 a.m.", "noon", "midnight"; otherwise "8:30 p.m.".
  const time = (unix: number) => (unix % 3600 === 0 ? hourLabel(unix) : clock(unix));
  const at = (unix: number) =>
    dayKey(unix) === dayKey(nowMs / 1000) ? time(unix) : `${time(unix)} ${weekday(unix)}`;
  return inEffect(event, nowMs) ? `In effect now, until ${at(event.window.end)}` : `Not in effect now. Starts ${at(event.window.start)}`;
}

export function eventLabel(event: RoadEvent, nowMs?: number): string {
  if (event.fullClosure && event.planned && nowMs !== undefined && event.window) {
    return inEffect(event, nowMs) ? "Closed now (scheduled)" : "Scheduled closure";
  }
  if (event.fullClosure) return event.planned ? "Scheduled closure" : "Road closed";
  return EVENT_LABEL[event.type] ?? "Incident";
}

export const URGENT_COLOR = "#C62828";
export const ROUTINE_COLOR = "#B26A00";

export function ago(unixSeconds: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs / 1000 - unixSeconds) / 60));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}

// --- Formatting -------------------------------------------------------------

const TZ = "America/Chicago";
const CLOCK = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const HOUR = new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: TZ });
const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: TZ });
const DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });

const ap = (text: string) => text.replace("AM", "a.m.").replace("PM", "p.m.");

/** "4:14 p.m." */
export const clock = (unix: number) => ap(CLOCK.format(unix * 1000));
/** "4 p.m.", and "noon" / "midnight" as a newspaper writes them. */
export function hourLabel(unix: number): string {
  const text = HOUR.format(unix * 1000);
  return text === "12 PM" ? "noon" : text === "12 AM" ? "midnight" : ap(text);
}

/** 511WI's "WI-29" / "US-51-BR" the way readers say them: "WIS 29", "US 51 Business". */
export const roadLabel = (roadway: string) =>
  roadway
    .replace(/-BR\b/g, " Business")
    .replace(/\bWI-/g, "WIS ")
    .replace(/\bUS-/g, "US ");
export const weekday = (unix: number) => WEEKDAY.format(unix * 1000);
export const dayKey = (unix: number) => DAY_KEY.format(unix * 1000);

/** "6 p.m." today, "6 a.m. Wednesday" otherwise. */
export function when(unix: number, nowMs: number): string {
  const sameDay = dayKey(unix) === dayKey(nowMs / 1000);
  if (sameDay) return hourLabel(unix);
  // "Midnight Thursday" can be read as either end of Thursday: name the night it ends instead.
  if (hourLabel(unix) === "midnight") {
    return dayKey(unix - 3600) === dayKey(nowMs / 1000) ? "midnight tonight" : `midnight ${weekday(unix - 3600)} night`;
  }
  return `${hourLabel(unix)} ${weekday(unix)}`;
}

/** To the minute: "3:40 p.m." today, "3:40 p.m. Tuesday" otherwise. */
export function whenExact(unix: number, nowMs: number): string {
  return dayKey(unix) === dayKey(nowMs / 1000) ? clock(unix) : `${clock(unix)} ${weekday(unix)}`;
}

/** A moment in the last day or so, to the minute: "3:40 p.m." today, "9:31 p.m. yesterday", else the weekday. */
export function whenPast(unix: number, nowMs: number): string {
  if (dayKey(unix) === dayKey(nowMs / 1000)) return clock(unix);
  return `${clock(unix)} ${dayKey(unix) === dayKey(nowMs / 1000 - 86400) ? "yesterday" : weekday(unix)}`;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const compass = (degrees: number) => COMPASS[Math.round(degrees / 45) % 8];

/** Snowfall the way a forecaster says it: "a dusting", "about 1 inch", "5.2 inches". */
export function snowAmount(inches: number): string {
  if (inches < 0.1) return "no snow";
  if (inches < 0.5) return "a dusting";
  if (inches < 1.5) return "about 1 inch";
  return `${inches.toFixed(inches < 10 ? 1 : 0).replace(/\.0$/, "")} inches`;
}

/** Short form for a chip: "—", "<½″", "5.2″". */
export function snowShort(inches: number): string {
  if (inches < 0.1) return "0″";
  if (inches < 0.5) return "<½″";
  return `${inches.toFixed(inches < 10 ? 1 : 0).replace(/\.0$/, "")}″`;
}

export const WX_LABEL: Record<Wx, string> = {
  clear: "Clear",
  partly: "Partly cloudy",
  cloudy: "Cloudy",
  snow: "Snow",
  rain: "Rain",
  mix: "Wintry mix",
  ice: "Freezing rain",
  fog: "Fog",
};

// --- The headline -----------------------------------------------------------

// Ten routes can share one storm: name three, count the rest.
const list = (items: string[]) => {
  if (items.length > 4) return `${items.slice(0, 3).join(", ")} and ${items.length - 3} other routes`;
  return items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
};

// A county is somewhere you are in, a highway something you are on:
// "Slippery stretches in Marathon County and on WIS 52 to Antigo."
const COUNTY_NAME = "Marathon County";
const slippery = (names: string[]) => {
  if (!names.includes(COUNTY_NAME)) return `Slippery stretches on ${list(names)}.`;
  const roads = names.filter((name) => name !== COUNTY_NAME);
  return `Slippery stretches in ${COUNTY_NAME}${roads.length ? ` and on ${list(roads)}` : ""}.`;
};

/** The ten-county view: every highway, no line of travel, and no card-level forecast. */
export const REGION_ID = "region";

const ROUTE_NAME: Record<string, string> = {
  county: COUNTY_NAME,
  south: "I-39 south",
  north: "US 51 north",
  west: "WIS 29 west",
  east: "WIS 29 east",
  marshfield: "WIS 97 to Marshfield",
  rapids: "WIS 34 to Wisconsin Rapids",
  antigo: "WIS 52 to Antigo",
  medford: "WIS 13 to Medford",
  rhinelander: "WIS 17 to Rhinelander",
  "fox-valley": "US 10",
};
export const routeName = (id: string) => ROUTE_NAME[id] ?? id;

export interface Verdict {
  level: "good" | "caution" | "bad" | "severe";
  headline: string;
  detail: string;
}

/** One sentence that answers the page's question, from the worst thing on it. */
export function verdict(areas: Area[], events: RoadEvent[], outlook: Hour[] | null, nowMs: number, town = "Wausau"): Verdict {
  // The region repeats what the county and the routes already say; it is named only
  // when the trouble is somewhere none of them go.
  const named = areas.filter((a) => a.id !== REGION_ID);
  const withWorst = (c: Condition) => {
    const hit = named.filter((a) => a.worst === c);
    // Trips from another town are named by where they go: "the drives to Minocqua and Rhinelander".
    const towns = hit.filter((a) => a.id.startsWith("from:")).map((a) => a.label.split(" to ").pop()!);
    const drives =
      towns.length === 0
        ? []
        : towns.length === 1
          ? [`the drive to ${towns[0]}`]
          : towns.length <= 3
            ? [`the drives to ${list(towns)}`]
            : [`the drives to ${towns.slice(0, 2).join(", ")} and ${towns.length - 2} more`];
    const names = [...hit.filter((a) => !a.id.startsWith("from:")).map((a) => routeName(a.id)), ...drives];
    const region = areas.find((a) => a.id === REGION_ID);
    const elsewhere = region?.worst === c && !named.some((a) => CONDITION_ORDER.indexOf(a.worst) <= CONDITION_ORDER.indexOf(c) && a.worst !== "No Report" && a.worst !== "Normal");
    // "Neighboring" is as seen from Marathon County; from another town it is simply somewhere else.
    const fromElsewhere = named.some((a) => a.id.startsWith("from:"));
    return names.length === 0 && elsewhere
      ? [fromElsewhere ? "highways elsewhere in the region" : "highways in neighboring counties"]
      : names;
  };
  const tna = withWorst("Travel Not Advised");
  const covered = withWorst("Completely Covered");
  const partly = withWorst("Partially Covered");
  const urgent = events.filter(isUrgent);
  const closures = urgent.filter((e) => e.fullClosure).length;
  const crashes = urgent.length - closures;

  // Off season, or 511 silent: never call the roads good on no evidence.
  const reporting = areas.some((a) => a.worst !== "No Report");
  let level: Verdict["level"] = "good";
  let headline = reporting
    ? "Highways are in good winter driving condition."
    : "511 Wisconsin is not reporting winter road conditions right now.";
  if (tna.length) {
    level = "severe";
    headline = `Travel is not advised on parts of ${list(tna)}.`;
  } else if (covered.length) {
    level = "bad";
    headline = `Snow covers parts of ${list(covered)}.`;
  } else if (partly.length) {
    level = "caution";
    headline = slippery(partly);
  } else if (urgent.length) {
    level = "caution";
    headline = reporting ? "Roads are in good shape, with trouble spots." : "Crashes or closures are reported on area highways.";
  }

  const parts: string[] = [];
  if (tna.length && covered.length) parts.push(`Snow covers parts of ${list(covered)}.`);
  if ((tna.length || covered.length) && partly.length) parts.push(slippery(partly));
  if (closures) parts.push(`${closures} road ${closures === 1 ? "closure" : "closures"} reported.`);
  if (crashes) parts.push(`${crashes} ${crashes === 1 ? "crash or incident" : "crashes or incidents"} reported.`);
  if (outlook) {
    const next = outlook.slice(0, 24);
    const snow = next.reduce((sum, h) => sum + h.snow, 0);
    const ice = next.reduce((sum, h) => sum + h.ice, 0);
    const first = next.find((h) => h.snow >= 0.05 || h.ice > 0);
    if (ice >= 0.01) {
      parts.push(`Freezing rain is in the ${town} forecast for the next 24 hours.`);
    } else if (snow >= 0.1 && first) {
      const started = first.t * 1000 <= nowMs;
      const amount = snowAmount(snow);
      parts.push(
        started
          ? `${amount.charAt(0).toUpperCase()}${amount.slice(1)} more snow expected in ${town} over the next 24 hours.`
          : `Snow is forecast in ${town} from about ${when(first.t, nowMs)}: ${amount} in 24 hours.`,
      );
    } else {
      // Nothing in the next day: say when the next snow is, if the outlook reaches it.
      const later = outlook.slice(24).find((h) => h.snow >= 0.05 || h.ice > 0);
      if (later) parts.push(`Next snow in the ${town} forecast: about ${when(later.t, nowMs)}.`);
      else if (level === "good") parts.push(`No snow in the ${town} forecast through ${weekday(outlook.at(-1)!.t)}.`);
    }
  }
  return { level, headline, detail: parts.join(" ") };
}

/** The most snow any town on a route expects in the next 24 hours, for its card. */
export function snowAhead(area: Area): { inches: number; town: string } | null {
  const stops = area.strip?.stops.filter((s) => s.forecast) ?? [];
  if (stops.length === 0) return null;
  const most = stops.reduce((a, b) => (b.forecast!.snow > a.forecast!.snow ? b : a));
  return { inches: most.forecast!.snow, town: most.name };
}

/**
 * What WisDOT means by each condition, shortened from 511 Wisconsin's help page
 * (511wi.gov/about/help, read Dec 22, 2026). Keep these faithful to that page: "Normal" really
 * does include wet pavement and icy bridges, and half the road is where "partially" ends.
 */
export const CONDITION_MEANING: Record<Condition, string> = {
  Normal: "Dry or wet pavement. Bridges can still be icy.",
  "Partially Covered": "Ice, slush or snow on up to half the road. It can be slick, packed or rutted, and lane markings can be hard to see.",
  "Completely Covered": "The whole road is covered and lane markings are hidden. Heavy snow, drifting or freezing rain make driving hazardous.",
  "Travel Not Advised":
    "Very poor visibility, with whiteouts at times. Salt and sand may not work, and plows and emergency vehicles may be pulled off the road.",
  "No Report": "511 has had no recent report for this stretch.",
};
