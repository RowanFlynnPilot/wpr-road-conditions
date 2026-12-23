import badgeUrl from "../assets/wpr-typewriter-badge.png";
import { CONDITION_COLOR, CONDITION_ORDER, CONDITION_TEXT, REGION_ID, clock, snowShort, verdict, weekday } from "../conditions";
import type { Conditions } from "../types";
import { countyList, stormWhere } from "./Briefing";

/**
 * A square summary to screenshot for social posts: the headline, the routes in the
 * worst shape, and the most snow expected. Opened with ?card in the address; it is
 * not linked from the page.
 */
export function SocialCard({ data, now }: { data: Conditions; now: number }) {
  const v = verdict(data.areas, data.events, data.outlook, now);
  const rank = (worst: string) => CONDITION_ORDER.indexOf(worst as (typeof CONDITION_ORDER)[number]);
  const routes = data.areas
    .filter((area) => area.id !== REGION_ID && area.worst !== "No Report")
    .sort((a, b) => rank(a.worst) - rank(b.worst));
  const troubled = routes.filter((area) => area.worst !== "Normal");
  // In a storm the card leads with the warning and adds what has fallen, so one route gives way.
  const storm = stormWhere(data.alerts);
  const stormEnds = storm ? storm.ends : 0;
  const measured = [...(data.snowReports ?? [])].sort((a, b) => b.inches - a.inches).slice(0, 3);
  const shown = (troubled.length ? troubled : routes).slice(0, storm && measured.length ? 3 : 5);
  // Every town once, with its 24-hour snow, most first.
  const snow = new Map<string, number>();
  for (const area of data.areas) {
    for (const stop of area.strip?.stops ?? []) if (stop.forecast) snow.set(stop.name, stop.forecast.snow);
  }
  const snowiest = [...snow].filter(([, inches]) => inches >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const closures = data.events.filter((e) => e.fullClosure && !e.planned).length;
  const crashes = data.events.filter((e) => e.type === "accidentsAndIncidents" && !e.fullClosure).length;

  return (
    <main className="social">
      <div className="social__card">
        {storm ? (
          <p className="social__kicker social__kicker--storm">
            <span className="social__storm">
              {storm.event}: {countyList(storm.counties)}
              {Number.isFinite(stormEnds) && stormEnds > 0 && ` until ${clock(stormEnds)} ${weekday(stormEnds)}`}
            </span>
            Roads at {clock(data.generatedAt)} {weekday(data.generatedAt)}
          </p>
        ) : (
          <p className="social__kicker">
            Road conditions · {clock(data.generatedAt)} {weekday(data.generatedAt)}
          </p>
        )}
        <h1>{v.headline}</h1>
        <ul className="social__routes">
          {shown.map((area) => (
            <li key={area.id}>
              <span>{area.label}</span>
              <span className="pill pill--lg" style={{ background: CONDITION_COLOR[area.worst], color: CONDITION_TEXT[area.worst] }}>
                {area.worst}
              </span>
            </li>
          ))}
        </ul>
        {!troubled.length && routes.length > shown.length && <p className="social__more">All {routes.length} areas are reported normal.</p>}
        {troubled.length > shown.length && <p className="social__more">And {troubled.length - shown.length} more.</p>}
        <div className="social__facts">
          {storm && measured.length > 0 && (
            <p>
              <strong>Snow measured so far</strong>
              {measured.map((report) => `${report.place || report.county} ${report.inches}″`).join(" · ")}
            </p>
          )}
          {snowiest.length > 0 && (
            <p>
              <strong>{storm && measured.length > 0 ? "Still to come, next 24 hours" : "Snow, next 24 hours"}</strong>
              {snowiest.map(([town, inches]) => `${town} ${snowShort(inches)}`).join(" · ")}
            </p>
          )}
          {(closures > 0 || crashes > 0) && (
            <p>
              <strong>Right now</strong>
              {[closures && `${closures} road ${closures === 1 ? "closure" : "closures"}`, crashes && `${crashes} ${crashes === 1 ? "crash" : "crashes"}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        <footer>
          <img src={badgeUrl} alt="" width="64" height="64" />
          <p>
            <strong>Wausau Pilot &amp; Review</strong>
            Live conditions, cameras and forecast: wausaupilotandreview.com
          </p>
          <p className="social__src">Source: 511 Wisconsin, National Weather Service</p>
        </footer>
      </div>
      <p className="social__note">
        For the newsroom: screenshot the square above. It shows the data as of the time printed on it; reload for the latest.
      </p>
    </main>
  );
}
