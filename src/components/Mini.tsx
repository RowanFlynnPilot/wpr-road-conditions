import { track } from "../analytics";
import { CONDITION_COLOR, CONDITION_ORDER, REGION_ID, clock, verdict, weekday } from "../conditions";
import { ACTIVE_SPONSOR } from "../sponsor";
import type { Condition, Conditions } from "../types";
import { countyList, homeAlert, stormWhere, type Where } from "./Briefing";
import { Hub } from "./Hub";
import { destination } from "./StatusStrip";

const STALE_SECONDS = 30 * 60;
const SHORT: Record<Condition, string> = {
  "Travel Not Advised": "travel not advised",
  "Completely Covered": "snow covered",
  "Partially Covered": "slippery in places",
  Normal: "normal",
  "No Report": "no report",
};

/**
 * The report as a small card: the headline, the routes by condition and the hero's map, for
 * the home page or a sidebar (add ?mini to the address). The whole card is one link to the
 * full tool. With &image it is the still the deploy run photographs for the newsletter
 * (scripts/newsletter-image.mjs): the time is spelled out with its day, since a picture in an
 * email cannot update itself. Null data means the report could not load.
 */
export function Mini({ data, now, image }: { data: Conditions | null; now: number; image: boolean }) {
  const open = image ? {} : { href: destination(), target: "_top", rel: "noopener", onClick: () => track("mini_click") };
  const Tag = image ? "div" : "a";
  if (!data) {
    return (
      <Tag className="mini mini--plain" {...open}>
        <span className="mini__text">
          <span className="mini__kicker">Road conditions · central Wisconsin</span>
          <strong>How are the roads right now?</strong>
          <span className="mini__detail">Live highway conditions, traffic cameras and the snow forecast for Wausau and ten routes out of it.</span>
          <span className="mini__go">Live map and cameras</span>
        </span>
      </Tag>
    );
  }
  const v = verdict(data.areas, data.events, data.outlook, now);
  const areas = data.areas.filter((area) => area.id !== REGION_ID);
  const counts = CONDITION_ORDER.flatMap((condition) => {
    const n = areas.filter((area) => area.worst === condition).length;
    return n > 0 ? [{ condition, n }] : [];
  });
  // Marathon County's own alert leads; a storm warning somewhere else follows, with its counties.
  const home = homeAlert(data.alerts);
  const storm = stormWhere(data.alerts);
  const away = storm && storm.event !== home?.event ? storm : null;
  const until = (alert: Where) => (Number.isFinite(alert.ends) ? ` until ${clock(alert.ends).replace(":00", "")} ${weekday(alert.ends)}` : "");
  const stale = now / 1000 - data.generatedAt > STALE_SECONDS;
  const at = clock(data.generatedAt);
  return (
    <Tag className={`mini${image ? " mini--image" : ""}`} {...open}>
      <span className="mini__text">
        <span className="mini__kicker">
          {image ? `Roads as of ${at} ${weekday(data.generatedAt)}` : `Road conditions · ${stale ? "as of " : ""}${at}`}
        </span>
        {home && (
          <span className={`mini__storm${home.warning ? "" : " mini__storm--advisory"}`}>
            Marathon County: {home.event}
            {!away && until(home)}
          </span>
        )}
        {away && (
          <span className="mini__storm">
            {away.event}: {countyList(away.counties)}
            {!home && until(away)}
          </span>
        )}
        <strong className={v.headline.length > 62 ? "mini__long" : undefined}>{v.headline}</strong>
        {/* With three or four conditions to count there is no room for a second sentence. */}
        {v.detail && counts.length <= 2 && !(home && away) && <span className="mini__detail">{v.detail}</span>}
        <span className="mini__counts" aria-label="Routes by worst condition">
          {counts.map(({ condition, n }) => (
            <span key={condition}>
              <i style={{ background: CONDITION_COLOR[condition] }} />
              <b>{n}</b> {counts.length === 1 ? `routes ${SHORT[condition]}` : SHORT[condition]}
            </span>
          ))}
        </span>
        <span className="mini__foot">
          <span className="mini__go">{image ? "See the live map, cameras and forecast" : "Live map and cameras"}</span>
          {ACTIVE_SPONSOR && <span className="mini__by">Presented by {ACTIVE_SPONSOR.name}</span>}
        </span>
      </span>
      <span className="mini__map">
        <Hub areas={data.areas} segments={data.segments} origin="Wausau" plain />
      </span>
    </Tag>
  );
}
