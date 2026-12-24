export type Condition =
  | "Normal"
  | "Partially Covered"
  | "Completely Covered"
  | "Travel Not Advised"
  | "No Report";

export type LatLon = [number, number];

export interface Area {
  id: string;
  /** Which row of cards it sits in: the whole-area views, day trips, long corridors. */
  /** "link" is a connector between two towns: no card, used only to build trips from other towns. */
  group: "area" | "near" | "far" | "link";
  label: string;
  via: string;
  worst: Condition;
  miles: Record<Condition, number>;
  /** Null when 511 has no winter report for this area (the off season). */
  updated: number | null;
  closureCount: number;
  /** Scheduled full closures whose posted hours include now. */
  closedNowCount: number;
  scheduledClosureCount: number;
  incidentCount: number;
  alertCount: number;
  strip: Strip | null;
  /** Against the report of about an hour ago; null when little changed or there is nothing to compare. */
  trend?: "worse" | "better" | null;
  /** Camera ids borrowed from nearby highways, for a route with none of its own. */
  nearbyCameras?: number[];
}

/** What a town can expect over the next 24 hours. */
export interface StopForecast {
  temp: number;
  low: number;
  snow: number;
  ice: number;
  gust: number | null;
  wx: Wx;
  snowStart: number | null;
}

/** A route straightened into a line from 0 (first stop) to 1 (last). */
export interface Strip {
  stops: { name: string; lat: number; lon: number; at: number; forecast: StopForecast | null }[];
  spans: { id: number; from: number; to: number; condition: Condition }[];
  marks: { kind: "event" | "camera"; id: number; at: number }[];
}

export type Wx = "clear" | "partly" | "cloudy" | "snow" | "rain" | "mix" | "ice" | "fog";

export interface Hour {
  t: number;
  temp: number;
  feels: number;
  pop: number;
  snow: number;
  ice: number;
  wind: number | null;
  gust: number | null;
  vis: number | null;
  wx: Wx;
  day: boolean;
}

export interface Current {
  temp: number;
  feels: number;
  wind: number | null;
  gust: number | null;
  windDir: number | null;
  vis: number | null;
  text: string | null;
  observed: number;
}

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  temp: number;
  surface: string | null;
  vis: number | null;
  areas: string[];
  observed: number;
}

export interface Sign {
  id: string;
  name: string;
  roadway: string;
  direction: string;
  pages: string[][];
  lat: number;
  lon: number;
  areas: string[];
  updated: number;
}

export interface Segment {
  id: number;
  roadway: string;
  /** One county, title case: "Marathon". */
  county: string;
  location: string;
  condition: Condition;
  surface: string;
  /** The fraction of this stretch's miles a route drives, by route id, when it is not all of it. */
  share?: Record<string, number>;
  areas: string[];
  miles: number;
  updated: number;
  lines: LatLon[][];
  /** For a route that drives only part of this stretch: that part's shape, by area id. */
  parts?: Record<string, LatLon[][]>;
}

/** The shape to draw for an area: the part it drives when it does not take the whole stretch. */
export const shapeFor = (segment: Segment, areaId: string): LatLon[][] => segment.parts?.[areaId] ?? segment.lines;

export interface RoadEvent {
  id: number;
  /** One of the four known types, or whatever new one 511 starts sending. */
  type: "roadwork" | "closures" | "accidentsAndIncidents" | "specialEvents" | (string & {});
  roadway: string;
  description: string;
  county: string | null;
  fullClosure: boolean;
  planned: boolean;
  /** Scheduled work only: the hours it is in effect now or next (unix seconds), when 511 gives them. */
  window: { start: number; end: number } | null;
  lat: number;
  lon: number;
  areas: string[];
  updated: number;
}

export interface Camera {
  id: number;
  roadway: string;
  location: string;
  lat: number;
  lon: number;
  areas: string[];
  imageUrl: string;
  /** WisDOT's live HLS stream for this camera, when 511WI lists one. */
  videoUrl: string | null;
}

export interface Alert {
  id: string;
  event: string;
  headline: string;
  severity: string;
  counties: string[];
  areas: string[];
  /** When it takes effect (ISO); absent in data from before this was kept, null when not given. */
  starts?: string | null;
  ends: string;
  instruction: string | null;
}

export interface SnowReport {
  lat: number;
  lon: number;
  inches: number;
  /** When it was measured, unix. */
  at: number;
  place: string;
  county: string;
  /** Who measured it: "Trained Spotter", "CoCoRaHS", "Public". */
  source: string;
}

export interface Incident {
  id: number;
  /** When a run first saw it, unix. */
  t: number;
  kind: "crash" | "closure";
  roadway: string;
  county: string | null;
}

export type OddsBand = "slight" | "moderate" | "high";

/** One forecast day (6 p.m. to 6 p.m. Central) and the odds of at least that many inches, by inches. */
export interface OddsDay {
  start: number;
  end: number;
  odds: Partial<Record<"4" | "8" | "12" | "ice", OddsBand>>;
}

/** One day of the Winter Storm Outlook: the chance (10, 30, 50 or 80, "or more") that snow or ice reaches warning levels. */
export interface StormDay {
  start: number;
  end: number;
  snow?: number;
  ice?: number;
}

/**
 * One day (6 a.m. to 6 a.m. Central) of the Weather Prediction Center's probabilistic storm
 * severity index: the percent chance of winter-storm impacts at each level, and of minor
 * impacts from ice or blowing snow alone. Chances under 10 are absent.
 */
export interface WeekDay {
  start: number;
  end: number;
  minor?: number;
  moderate?: number;
  major?: number;
  ice?: number;
  blowing?: number;
}

/** One power outage, as the utility's own map gives it. Times are the utility's words. */
export interface Outage {
  lat: number;
  lon: number;
  /** Customers out inside the ten counties. */
  customers: number;
  county: string;
  places: string[];
  cause: string;
  crew: string;
  since: string;
  restore: string;
}

export interface Outages {
  fetched: number;
  utility: string;
  customers: number;
  /** Customers out by county, most first. */
  counties: Record<string, number>;
  items: Outage[];
}

export interface Conditions {
  generatedAt: number;
  /** False when 511 is reporting no winter road conditions at all. */
  inSeason: boolean;
  areas: Area[];
  segments: Segment[];
  /** The last two hours of runs, oldest first. `segments` is each stretch's place in the condition order (-1: no report). */
  history?: { t: number; areas: Record<string, [number | null, number]>; segments?: Record<string, number> }[];
  events: RoadEvent[];
  cameras: Camera[];
  alerts: Alert[];
  /** False when the Weather Service did not answer: no alerts shown is then not "no alerts". */
  alertsAvailable: boolean;
  // Optional sources: null or empty when one was unavailable for this run.
  current: Current | null;
  outlook: Hour[] | null;
  /** The hourly forecast for every town a route stops at, by town name. */
  outlooks?: Record<string, Hour[]>;
  sun: { rise: number; set: number };
  impact: { day: number; level: string }[];
  /** Snow measured on the ground and reported to the Weather Service in the last two days. */
  snowReports?: SnowReport[];
  /** Crashes and unplanned closures first seen in the last day; `since` is how far back the list reaches. */
  incidents?: { since: number; items: Incident[] };
  /** Weather Prediction Center odds of a heavy snow, by town; null when unavailable. */
  snowOdds?: { fetched: number; towns: Record<string, OddsDay[]> } | null;
  /** Key messages from each Weather Service office's latest forecast discussion, and each town's office. */
  forecasters?: {
    fetched: number;
    offices: Record<string, { name: string; issued: number; items: string[] }>;
    towns: Record<string, string>;
  } | null;
  /** Weather Prediction Center four-day Winter Storm Outlook (experimental), by town; `through` is the last hour it covers. */
  stormOutlook?: { fetched: number; through: number | null; towns: Record<string, StormDay[]> } | null;
  /** Seven-day storm-impact odds by town; `through` is the last hour the service covers. */
  weekAhead?: { fetched: number; through: number | null; towns: Record<string, WeekDay[]> } | null;
  /** Power outages from one utility; null when it could not be read. */
  outages?: Outages | null;
  stations: Station[];
  signs: Sign[];
  travelTimes: TravelTime[];
  notices: Notice[];
}

/** A link 511 Wisconsin times around Wausau. */
export interface TravelTime {
  id: string;
  name: string;
  miles: number;
  minutes: number;
  usual: number;
  delay: number;
  updated: number;
}

/** An alert from 511 Wisconsin itself, for this region or the whole state. */
export interface Notice {
  message: string;
  important: boolean;
}
