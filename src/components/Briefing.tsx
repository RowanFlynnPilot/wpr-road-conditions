import { CONDITION_ORDER, clock, snowAhead, snowShort, weekday } from "../conditions";
import type { Alert, Area } from "../types";
import { problems } from "./RouteCards";
import { WarningIcon } from "./icons";

/** The warnings that change what a reader should see first. */
const STORM = /^(Winter Storm|Blizzard|Ice Storm) Warning$/;

export const stormAlert = (alerts: Alert[]) => alerts.find((alert) => STORM.test(alert.event)) ?? null;

/** "Clark County", "Clark and Taylor counties", "Chippewa, Clark, Taylor and 2 more counties". */
export function countyList(names: string[]): string {
  if (names.length === 1) return `${names[0]} County`;
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]} counties`;
}

export interface Where {
  event: string;
  counties: string[];
  /** Unix seconds, or NaN. */
  ends: number;
  warning: boolean;
}

/** The storm warning with every county it covers: a warning is never shown without its place. */
export function stormWhere(alerts: Alert[]): Where | null {
  const first = stormAlert(alerts);
  if (!first) return null;
  const same = alerts.filter((alert) => alert.event === first.event);
  const counties = [...new Set(same.flatMap((alert) => alert.counties))].sort();
  const ends = Math.max(...same.map((alert) => Date.parse(alert.ends) / 1000).filter(Number.isFinite));
  return { event: first.event, counties, ends: Number.isFinite(ends) ? ends : NaN, warning: true };
}

const TIER = (event: string) => (/Warning$/.test(event) ? 0 : /Watch$/.test(event) ? 1 : 2);

/** Marathon County's own alert, the most serious first: what most readers are under. */
export function homeAlert(alerts: Alert[]): Where | null {
  const here = alerts.filter((alert) => alert.counties.includes("Marathon")).sort((a, b) => TIER(a.event) - TIER(b.event))[0];
  if (!here) return null;
  return { event: here.event, counties: ["Marathon"], ends: Date.parse(here.ends) / 1000, warning: TIER(here.event) === 0 };
}

/** The route in the worst shape right now, or null when none is worse than normal. */
export function worstRoute(areas: Area[]): Area | null {
  const rank = (area: Area) => CONDITION_ORDER.indexOf(area.worst); // worst first in CONDITION_ORDER
  const bad = (area: Area) => CONDITION_ORDER.filter((c) => c !== "Normal" && c !== "No Report").reduce((sum, c) => sum + area.miles[c], 0);
  const routes = areas.filter((area) => area.strip && area.worst !== "Normal" && area.worst !== "No Report");
  if (routes.length === 0) return null;
  return routes.reduce((a, b) => (rank(b) < rank(a) || (rank(b) === rank(a) && bad(b) > bad(a)) ? b : a));
}

const HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" });
const isMorning = (nowMs: number) => {
  const hour = Number(HOUR.format(nowMs));
  return hour >= 5 && hour < 9;
};

interface Props {
  alerts: Alert[];
  /** The route on screen. */
  area: Area;
  /** Set when a storm warning put the worst-hit route on screen in place of the reader's own. */
  usual: Area | null;
  stormPick: boolean;
  /** The reader's remembered route, if they have one. */
  remembered: Area | null;
  now: number;
  onSelect: (id: string) => void;
}

/** One line above the cards when there is a reason for it: a storm warning, or the morning drive. */
export function Briefing({ alerts, area, usual, stormPick, remembered, now, onSelect }: Props) {
  const storm = stormWhere(alerts);
  if (storm) {
    const ends = storm.ends;
    const home = homeAlert(alerts);
    return (
      <aside className="briefing briefing--storm" aria-label="Storm briefing">
        <WarningIcon size={20} />
        <p>
          <strong>
            {storm.event} for {countyList(storm.counties)}
          </strong>
          {Number.isFinite(ends) && ` until ${clock(ends)} ${weekday(ends)}`}.{" "}
          {home && home.event !== storm.event && `Marathon County is under a ${home.event}. `}
          {stormPick ? `Showing the hardest-hit route, ${area.label}.` : "Radar is on and the hardest-hit routes are marked below."}
        </p>
        {stormPick && usual && usual.id !== area.id && (
          <button type="button" onClick={() => onSelect(usual.id)}>
            Show {usual.label}
          </button>
        )}
      </aside>
    );
  }
  if (!remembered?.strip || !isMorning(now)) return null;
  const parts = problems(remembered);
  const ahead = snowAhead(remembered);
  return (
    <aside className="briefing" aria-label="This morning's drive">
      <p>
        <strong>This morning, {remembered.label}:</strong>{" "}
        {remembered.worst === "No Report" ? "no report from 511" : parts.length ? parts.join(", ") : "no problems reported"}
        {ahead && (ahead.inches >= 0.1 ? `, and up to ${snowShort(ahead.inches)} of snow in the next 24 hours.` : ", and no snow expected today.")}
        {!ahead && "."}
      </p>
      {remembered.id !== area.id && (
        <button type="button" onClick={() => onSelect(remembered.id)}>
          Show it
        </button>
      )}
    </aside>
  );
}
