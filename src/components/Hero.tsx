import { ago, clock, compass, verdict } from "../conditions";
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
  data: Conditions;
  now: number;
  stale: boolean;
  selected: string;
  onSelect: (id: string) => void;
}

export function Hero({ data, now, stale, selected, onSelect }: Props) {
  const v = verdict(data.areas, data.events, data.outlook, now);
  return (
    <header className={`hero hero--${v.level}`}>
      <div className="hero__main">
        <p className="hero__kicker">Road conditions · Marathon County, central Wisconsin and the routes out of Wausau</p>
        <h1>{v.headline}</h1>
        {v.detail && <p className="hero__dek">{v.detail}</p>}
        <p className="hero__stamp">
          <span className={stale ? "pulse pulse--stale" : "pulse"} aria-hidden="true" />
          Updated <span className="mono">{ago(data.generatedAt, now)}</span>
          <span className="hero__src"> · 511 Wisconsin and the National Weather Service</span>
        </p>
        {stale && (
          <p className="hero__stale" role="alert">
            This data is more than 30 minutes old. Check <a href="https://511wi.gov">511wi.gov</a> before you
            travel.
          </p>
        )}
      </div>
      <Hub areas={data.areas} selected={selected} onSelect={onSelect} />
      <Now data={data} now={now} />
    </header>
  );
}
