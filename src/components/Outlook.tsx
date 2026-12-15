import { WX_LABEL, dayKey, hourLabel, snowAmount, weekday, when } from "../conditions";
import type { Hour } from "../types";
import { SnowflakeIcon, WxIcon } from "./icons";

const CELL = 25;
const PAD_X = 14;
const Y = { day: 16, icon: 28, hour: 64, tempTop: 92, tempBottom: 150, snowTop: 176, snowBottom: 226, gust: 250 };
const HEIGHT = 262;
const TICK = 3; // label every third hour

const x = (index: number) => PAD_X + index * CELL + CELL / 2;

/** NWS writes "WINTER WEATHER AREA" or "MODERATE IMPACTS"; print "Winter weather area", "Moderate". */
function level(text: string): string {
  const plain = text.toLowerCase().replace(/\bimpacts?\b/g, "").trim();
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

const DAY_NAME = ["Today", "Tomorrow", "Day after"];

interface Props {
  hours: Hour[];
  impact: { day: number; level: string }[];
  now: number;
}

function Stats({ hours, now }: { hours: Hour[]; now: number }) {
  const next = hours.slice(0, 24);
  const snow = next.reduce((sum, h) => sum + h.snow, 0);
  const ice = next.reduce((sum, h) => sum + h.ice, 0);
  const first = next.find((h) => h.snow >= 0.05 || h.ice > 0);
  const later = hours.slice(24).find((h) => h.snow >= 0.05 || h.ice > 0);
  const low = next.reduce((a, b) => (b.temp < a.temp ? b : a));
  const chill = next.reduce((a, b) => (b.feels < a.feels ? b : a));
  const gusts = next.filter((h) => h.gust !== null);
  const gust = gusts.length ? gusts.reduce((a, b) => (b.gust! > a.gust! ? b : a)) : null;
  const vis = next.filter((h) => h.vis !== null && h.vis < 3);
  return (
    <dl className="stats">
      <div className={snow >= 0.1 || ice > 0 ? "stat stat--hot" : "stat"}>
        <dt>Snow, next 24 hours</dt>
        <dd>{ice >= 0.01 ? "Ice possible" : snow < 0.1 ? "None" : snowAmount(snow).replace("about ", "≈ ")}</dd>
        <dd className="stat__note">
          {first && (snow >= 0.1 || ice > 0)
            ? first.t * 1000 <= now
              ? "Falling now"
              : `Starting about ${when(first.t, now)}`
            : later
              ? `Snow possible from about ${when(later.t, now)}`
              : "Nothing in the forecast"}
        </dd>
      </div>
      <div className="stat">
        <dt>Coldest</dt>
        <dd>{low.temp}°</dd>
        <dd className="stat__note">
          About {when(low.t, now)}
          {chill.feels < low.temp - 3 && ` · feels like ${chill.feels}°`}
        </dd>
      </div>
      <div className="stat">
        <dt>Strongest gusts</dt>
        <dd>{gust ? `${gust.gust} mph` : "—"}</dd>
        <dd className="stat__note">
          {gust ? `About ${when(gust.t, now)}` : "Not forecast"}
          {gust && gust.gust! >= 30 && snow >= 1 && " · blowing snow likely"}
        </dd>
      </div>
      <div className={vis.length ? "stat stat--hot" : "stat"}>
        <dt>Visibility</dt>
        <dd>{vis.length ? `Down to ${Math.min(...vis.map((h) => h.vis!))} mi` : "Good"}</dd>
        <dd className="stat__note">{vis.length ? `From about ${when(vis[0]!.t, now)}` : "No fog or heavy snow forecast"}</dd>
      </div>
    </dl>
  );
}

function Chart({ hours }: { hours: Hour[] }) {
  const width = PAD_X * 2 + hours.length * CELL;
  const temps = hours.map((h) => h.temp);
  const hi = Math.max(...temps);
  const lo = Math.min(...temps);
  const tempY = (t: number) =>
    hi === lo ? (Y.tempTop + Y.tempBottom) / 2 : Y.tempTop + ((hi - t) / (hi - lo)) * (Y.tempBottom - Y.tempTop);
  const line = hours.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${tempY(h.temp).toFixed(1)}`).join(" ");
  const peak = Math.max(...hours.map((h) => h.snow));
  // Bars are inches per hour; an inch an hour fills the band unless it snows harder.
  const scale = Math.max(peak, 0.5);
  const snowY = (s: number) => Y.snowBottom - (s / scale) * (Y.snowBottom - Y.snowTop);
  const total = hours.reduce((sum, h) => sum + h.snow, 0);
  const freezing = tempY(32);

  // Contiguous night runs, for shading.
  const nights: [number, number][] = [];
  hours.forEach((h, i) => {
    if (h.day) return;
    const last = nights.at(-1);
    if (last && last[1] === i) last[1] = i + 1;
    else nights.push([i, i + 1]);
  });
  const days = hours
    .map((h, i) => ({ h, i }))
    .filter(({ h, i }) => i === 0 || dayKey(h.t) !== dayKey(hours[i - 1]!.t));

  const summary =
    `Hourly forecast for Wausau, ${hourLabel(hours[0]!.t)} ${weekday(hours[0]!.t)} to ` +
    `${hourLabel(hours.at(-1)!.t)} ${weekday(hours.at(-1)!.t)}. Temperatures from ${lo} to ${hi} degrees. ` +
    (total >= 0.1 ? `${snowAmount(total)} of snow in total.` : "No snow.");

  return (
    <div className="chart" tabIndex={0} role="group" aria-label="Hourly forecast chart, scrollable">
      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={summary}>
        {nights.map(([from, to]) => (
          <rect
            key={from}
            className="chart__night"
            x={PAD_X + from * CELL}
            y={22}
            width={(to - from) * CELL}
            height={HEIGHT - 22}
            rx="6"
          />
        ))}
        {days.map(({ h, i }) => (
          <g key={h.t}>
            {i > 0 && <line className="chart__midnight" x1={PAD_X + i * CELL} x2={PAD_X + i * CELL} y1={4} y2={HEIGHT} />}
            {hours.length - i >= 4 && (
              <text className="chart__day" x={PAD_X + i * CELL + 6} y={Y.day}>
                {i === 0 ? "Today" : weekday(h.t)}
              </text>
            )}
          </g>
        ))}

        {hours.map((h, i) =>
          i % TICK === 0 ? (
            <g key={h.t}>
              <g className={`chart__icon chart__icon--${h.wx}`} transform={`translate(${x(i) - 10}, ${Y.icon})`}>
                <title>{WX_LABEL[h.wx]}</title>
                <WxIcon wx={h.wx} day={h.day} />
              </g>
              <text className="chart__hour" x={x(i)} y={Y.hour}>
                {hourLabel(h.t).replace(".m.", "").replace(" ", "")}
              </text>
            </g>
          ) : null,
        )}

        {lo < 32 && hi > 32 && (
          <g>
            <line className="chart__freeze" x1={PAD_X} x2={width - PAD_X} y1={freezing} y2={freezing} />
            <text className="chart__freeze-label" x={width - PAD_X - 2} y={freezing - 4}>
              32° freezing
            </text>
          </g>
        )}
        <path className="chart__temp" d={line} />
        {hours.map((h, i) =>
          i % TICK === 0 ? (
            <g key={h.t}>
              <circle className="chart__dot" cx={x(i)} cy={tempY(h.temp)} r="3.2" />
              <text className="chart__temp-label" x={x(i)} y={tempY(h.temp) - 9}>
                {h.temp}°
              </text>
            </g>
          ) : null,
        )}

        <line className="chart__base" x1={PAD_X} x2={width - PAD_X} y1={Y.snowBottom} y2={Y.snowBottom} />
        {total < 0.1 ? (
          <text className="chart__none" x={PAD_X + 6} y={Y.snowBottom - 8}>
            No snow in this forecast
          </text>
        ) : (
          hours.map((h, i) =>
            h.snow >= 0.01 ? (
              <rect
                key={h.t}
                className="chart__snow"
                x={PAD_X + i * CELL + 3}
                y={snowY(h.snow)}
                width={CELL - 6}
                height={Y.snowBottom - snowY(h.snow)}
                rx="2"
              >
                <title>{`${hourLabel(h.t)}: ${h.snow.toFixed(1)} in. of snow`}</title>
              </rect>
            ) : null,
          )
        )}
        {total >= 0.1 && (
          <text className="chart__axis" x={PAD_X + 6} y={Y.snowTop - 6}>
            Snow per hour (tallest bar {peak.toFixed(1)}″)
          </text>
        )}

        {hours.map((h, i) =>
          i % TICK === 0 && h.gust !== null ? (
            <text key={h.t} className={h.gust >= 30 ? "chart__gust chart__gust--strong" : "chart__gust"} x={x(i)} y={Y.gust}>
              {h.gust}
            </text>
          ) : null,
        )}
      </svg>
      <p className="chart__key">
        <span>
          <i className="key key--temp" /> Temperature
        </span>
        <span>
          <i className="key key--snow" /> Snowfall
        </span>
        <span>
          <i className="key key--night" /> Dark
        </span>
        <span>Bottom row: wind gusts, mph</span>
      </p>
    </div>
  );
}

export function Outlook({ hours, impact, now }: Props) {
  return (
    <section className="section outlook" aria-labelledby="outlook-title">
      <div className="section__head">
        <h2 id="outlook-title">The next {hours.length} hours in Wausau</h2>
        <p className="section__note">National Weather Service forecast</p>
      </div>
      {impact.length > 0 && (
        <p className="impact">
          <SnowflakeIcon />
          <span>
            <strong>Storm impact outlook</strong>
            {impact.map(({ day, level: l }) => (
              <span key={day} className="impact__day">
                {DAY_NAME[day - 1]}: {level(l)}
              </span>
            ))}
            <span className="impact__src">NWS Winter Storm Severity Index</span>
          </span>
        </p>
      )}
      <Stats hours={hours} now={now} />
      <Chart hours={hours} />
    </section>
  );
}
