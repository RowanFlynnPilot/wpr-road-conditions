import { useState } from "react";
import type { Fresh } from "../fresh";
import { useCount } from "../motion";
import { HOME_TOWN } from "../origin";
import { CONDITION_COLOR, CONDITION_ORDER, REGION_ID, ago, clock, compass, verdict } from "../conditions";
import type { Conditions } from "../types";
import { Hub } from "./Hub";

function Now({ data, now }: { data: Conditions; now: number }) {
  const current = data.current;
  if (!current) return null;
  const sunset = data.sun.set;
  const sunrise = data.sun.rise;
  const seconds = now / 1000;
  // After dark the next thing a driver wants is sunrise; before it, sunset.
  const light =
    seconds < sunrise
      ? `Sunrise ${clock(sunrise)}`
      : seconds < sunset
        ? `Sunset ${clock(sunset)}`
        : `Dark since ${clock(sunset)}`;
  const wind =
    current.wind === null
      ? null
      : current.wind === 0
        ? "Calm"
        : `${current.windDir === null ? "" : `${compass(current.windDir)} `}${current.wind} mph`;
  return (
    <aside className="now" aria-label="Weather in Wausau right now">
      <p className="now__temp">
        {current.temp}
        <span>°F</span>
      </p>
      <p className="now__text">
        <span className="now__label">Wausau now</span>
        {current.text ?? "Observed"}
        {current.feels !== current.temp && ` · feels like ${current.feels}°`}
      </p>
      <dl className="now__facts">
        {wind && (
          <div>
            <dt>Wind</dt>
            <dd>
              {wind}
              {current.gust !== null && current.gust > (current.wind ?? 0) && `, gusts ${current.gust}`}
            </dd>
          </div>
        )}
        {current.vis !== null && (
          <div>
            <dt>Visibility</dt>
            <dd>{current.vis >= 10 ? "10+ mi" : `${current.vis} mi`}</dd>
          </div>
        )}
        <div>
          <dt>Daylight</dt>
          <dd>{light}</dd>
        </div>
      </dl>
    </aside>
  );
}

interface Props {
  /** The data as cut for the reader's starting town. */
  data: Conditions;
  /** The data as published, from Wausau: the headline is written from this. */
  base: Conditions;
  origin: string;
  now: number;
  stale: boolean;
  selected: string;
  onSelect: (id: string) => void;
  /** What the newest report changed, while that is news. */
  fresh: Fresh | null;
  /** Show one of those changes on the map. */
  onShowStretch: (id: number) => void;
  /** The list of changes is open: keep it up past its two minutes. */
  onHoldFresh: (held: boolean) => void;
}

const TALLY_WORD: Record<string, string> = {
  "Travel Not Advised": "travel not advised",
  "Completely Covered": "snow covered",
  "Partially Covered": "slippery in places",
  Normal: "in good condition",
  "No Report": "not reported",
};

/** The page in numbers, under the headline. The colored dots are also the key to the route graphic. */
/** A tally figure that counts to its value; screen readers get the figure itself. */
function Count({ value }: { value: number }) {
  const shown = useCount(value);
  return (
    <strong>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{value}</span>
    </strong>
  );
}

function Tally({ data }: { data: Conditions }) {
  const named = data.areas.filter((area) => area.id !== REGION_ID);
  const counts = CONDITION_ORDER.map((condition) => ({
    condition,
    count: named.filter((area) => area.worst === condition).length,
  })).filter((item) => item.count > 0);
  const closures = data.events.filter((event) => event.fullClosure && !event.planned).length;
  const crashes = data.events.filter((event) => event.type === "accidentsAndIncidents" && !event.fullClosure).length;
  return (
    <ul className="tally" aria-label="At a glance">
      {counts.map(({ condition, count }) => (
        <li key={condition}>
          <span className="tally__dot" style={{ background: CONDITION_COLOR[condition] }} aria-hidden="true" />
          <Count value={count} /> {TALLY_WORD[condition]}
        </li>
      ))}
      {closures > 0 && (
        <li className="tally__alert">
          <Count value={closures} /> road {closures === 1 ? "closure" : "closures"}
        </li>
      )}
      {crashes > 0 && (
        <li className="tally__alert">
          <Count value={crashes} /> {crashes === 1 ? "crash or incident" : "crashes or incidents"}
        </li>
      )}
    </ul>
  );
}

/** "New report just in", with what it changed. More than one change opens as a list; each goes to the map. */
function FreshLine({ fresh, onShow, onHold }: { fresh: Fresh; onShow: (id: number) => void; onHold: (held: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const more = fresh.changes.length - 1;
  return (
    <>
      <span className="hero__fresh" role="status">
        New report just in ·{" "}
        {fresh.changes[0] ? (
          <button type="button" className="hero__change" onClick={() => onShow(fresh.changes[0]!.id)}>
            {fresh.changes[0].text}
          </button>
        ) : (
          "no change on the roads"
        )}
        {more > 0 && (
          <>
            {" · "}
            <button
              type="button"
              className="hero__change"
              aria-expanded={open}
              onClick={() => {
                onHold(!open);
                setOpen(!open);
              }}
            >
              {more} more {more === 1 ? "change" : "changes"}
            </button>
          </>
        )}
      </span>
      {open && (
        <ul className="hero__changes">
          {fresh.changes.slice(1).map((change) => (
            <li key={change.id}>
              <button type="button" className="hero__change" onClick={() => onShow(change.id)}>
                {change.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Hero({ data, base, origin, now, stale, selected, onSelect, fresh, onShowStretch, onHoldFresh }: Props) {
  // From Wausau, the report as published. From another town, that town's own trips.
  // The snow line is about the reader's own town when its forecast was fetched.
  const local = origin !== HOME_TOWN ? base.outlooks?.[origin] : undefined;
  const v = verdict(
    (origin === HOME_TOWN ? base : data).areas,
    base.events,
    local ?? base.outlook,
    now,
    local ? origin : HOME_TOWN,
  );
  return (
    <header className={`hero hero--${v.level}`}>
      <div className="hero__main">
        <p className="hero__kicker">Winter road conditions · Central Wisconsin</p>
        <h1>{v.headline}</h1>
        {v.detail && <p className="hero__dek">{v.detail}</p>}
        <Tally data={data} />
        <div className="hero__stamp">
          <span className={stale ? "pulse pulse--stale" : "pulse"} aria-hidden="true" />
          Updated <span className="mono">{ago(data.generatedAt, now)}</span>
          {fresh ? (
            <FreshLine key={data.generatedAt} fresh={fresh} onShow={onShowStretch} onHold={onHoldFresh} />
          ) : (
            <span className="hero__src"> · 511 Wisconsin and the National Weather Service</span>
          )}
        </div>
        {stale && (
          <p className="hero__stale" role="alert">
            This data is more than 30 minutes old. Check <a href="https://511wi.gov">511wi.gov</a> before you
            travel.
          </p>
        )}
      </div>
      <figure className="hub-wrap">
        <Hub areas={data.areas} segments={data.segments} origin={origin} selected={selected} onSelect={onSelect} />
        <figcaption>Routes out of {origin} · select one</figcaption>
      </figure>
      <Now data={data} now={now} />
    </header>
  );
}
