import type { Conditions } from "../types";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SNOW_STEPS, snowStep } from "../snow";
import { ChartTip, TipRow, useTip } from "./ChartTip";
import { SnowGrid } from "./SnowGrid";
import { track } from "../analytics";
import { WX_LABEL, dayKey, hourLabel, snowAmount, weekday, when, whenPast } from "../conditions";
import { alertSpans, countyAt, type AlertSpan } from "../county";
import { useSeen } from "../motion";
import type { Alert, Hour, OddsDay, SnowReport, WeekDay } from "../types";
import { SnowflakeIcon, WxIcon } from "./icons";

const CELL = 23; // 36 hours plus the row names fit the page without scrolling on a desktop
const PAD_X = 14;
const Y = {
  day: 16, icon: 28, hour: 64, nightTop: 22, nightBottom: 72,
  tempTop: 98, tempBottom: 146, tempFloor: 158, pop: 183, snowTop: 196, snowBottom: 228, gust: 250,
};
const HEIGHT = 262;
const MIN_BAR = 5; // a trace of snow still has to be visible
// Row names sit in a column that stays put while the chart scrolls; `top` matches the rows above.
const ROWS = [
  { label: "Temperature", top: 112 },
  { label: "Chance of precipitation", top: 170 },
  { label: "Snow per hour", top: 204 },
  { label: "Gusts, mph", top: 240 },
];
const TICK = 3; // label every third hour

const x = (index: number) => PAD_X + index * CELL + CELL / 2;

// The Weather Service's Winter Storm Severity Index has five steps. Its lowest, "WINTER
// WEATHER AREA", means little on its own, so each step gets a name and what it means for driving.
const SCALE: { match: string; name: string; means: string }[] = [
  { match: "winter weather area", name: "Limited", means: "winter driving conditions" },
  { match: "minor", name: "Minor", means: "use caution while driving" },
  { match: "moderate", name: "Moderate", means: "hazardous driving" },
  { match: "major", name: "Major", means: "dangerous driving, avoid travel" },
  { match: "extreme", name: "Extreme", means: "travel may be impossible" },
];
const step = (text: string) => SCALE.findIndex((s) => text.toLowerCase().includes(s.match));

const DAY_NAME = ["Today", "Tomorrow", "Day after"];

function Impact({ impact }: { impact: { day: number; level: string }[] }) {
  return (
    <div className="impact">
      <p className="impact__title">
        <SnowflakeIcon />
        <strong>Storm impact outlook</strong>
        <span className="impact__src">NWS Winter Storm Severity Index</span>
      </p>
      <ul className="impact__days">
        {impact.map(({ day, level }) => {
          const at = step(level);
          const known = at >= 0;
          return (
            <li key={day} className="impact__day">
              <span className="impact__when">{DAY_NAME[day - 1]}</span>
              {known && (
                <span className="meter" aria-hidden="true">
                  {SCALE.map((s, i) => (
                    <i key={s.name} className={i <= at ? `meter__step meter__step--on meter__step--${at}` : "meter__step"} />
                  ))}
                </span>
              )}
              <span className="impact__level">
                <strong>{known ? SCALE[at]!.name : level}</strong>
                {known && <span className="impact__means">{SCALE[at]!.means}</span>}
                {known && <span className="sr-only">, level {at + 1} of 5</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface Props {
  /** Hourly forecasts by town. Wausau is the default and the only one with a storm outlook. */
  towns: Record<string, Hour[]>;
  /** The town the reader starts from: the forecast opens on it. */
  start?: string;
  /** Towns on the route on screen, listed first. */
  onRoute: string[];
  /** Where each town is, for the grid that lists them north to south. */
  places: Record<string, { lat: number; lon: number }>;
  /** Snow measured on the ground in the last two days. */
  reports?: SnowReport[];
  /** Odds of a heavy snow, by town. */
  odds?: Record<string, OddsDay[]>;
  storms?: Conditions["stormOutlook"];
  /** Seven-day storm-impact odds. */
  week?: Conditions["weekAhead"];
  forecasters?: Conditions["forecasters"];
  impact: { day: number; level: string }[];
  /** Weather Service alerts in coverage; the chart marks the hours one covers the town. */
  alerts?: Alert[];
  now: number;
}

const HOME = "Wausau";

const BAND = { slight: "10 to 39%", moderate: "40 to 69%", high: "70% or more" } as const;
const PIPS = { slight: 1, moderate: 2, high: 3 } as const;

/**
 * The key messages from the forecast office that covers the charted town: the forecasters' own
 * summary, in their words, from the top of their latest discussion.
 */
function KeyMessages({ said, town, now }: { said: NonNullable<Conditions["forecasters"]>; town: string; now: number }) {
  const office = said.offices[said.towns[town] ?? ""];
  // On a phone four paragraphs push the rest of the forecast a screen down: the first, then the rest on request.
  const [all, setAll] = useState(() => !window.matchMedia("(max-width: 699px)").matches);
  if (!office || office.items.length === 0) return null;
  const items = all ? office.items : office.items.slice(0, 1);
  return (
    <div className="said">
      <h3>What the forecasters are saying</h3>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {!all && office.items.length > 1 && (
        <button type="button" className="snowgrid__more" onClick={() => setAll(true)}>
          Show all {office.items.length} messages
        </button>
      )}
      <p>
        Key messages from the National Weather Service in {office.name}, in its words · issued {whenPast(office.issued, now)}
      </p>
    </div>
  );
}

const STORM_PIPS: Record<number, number> = { 10: 1, 30: 2, 50: 3, 80: 4 };

/**
 * The Weather Prediction Center's two answers to "how big could this get?" for a town, in one
 * box: the four-day Winter Storm Outlook (the chance snow or freezing rain reaches Winter Storm
 * Warning levels; the page's only look past tomorrow, and experimental) and the odds of at
 * least 4, 8 and 12 inches. With neither in sight, one quiet line.
 */
/** The days the seven-day index covers from now on, each with the town's chances (or none). */
function weekDays(week: NonNullable<Conditions["weekAhead"]>, town: string, now: number): WeekDay[] {
  if (!week.through) return [];
  const mine = new Map((week.towns[town] ?? []).map((day) => [day.end, day]));
  const days: WeekDay[] = [];
  // Days end at 12Z; walk back from the last one covered to the one now in progress.
  for (let end = week.through; end * 1000 > now && days.length < 7; end -= 86400) days.unshift(mine.get(end) ?? { start: end - 86400, end });
  return days;
}

/**
 * The week ahead as seven columns: the chance each day of winter-storm impacts of any size
 * (the bar), with the chance of worse, and of ice or blowing snow, written under it.
 * The words "minor", "moderate" and "major" are the Weather Service's scale, never ours.
 */
function WeekAhead({ days, now }: { days: WeekDay[]; now: number }) {
  return (
    <>
      <h4>The week ahead: chance of winter-storm impacts</h4>
      <ol className="week">
        {days.map((day) => {
          const extra = [
            day.moderate ? `${day.moderate}% moderate` : "",
            day.major ? `${day.major}% major` : "",
            day.blowing ? `${day.blowing}% blowing snow` : "",
            day.ice ? `${day.ice}% ice` : "",
          ].filter(Boolean);
          const name = day.start * 1000 <= now ? "Today" : weekday(day.start).slice(0, 3);
          return (
            <li key={day.end} className={day.minor ? "week__day" : "week__day week__day--quiet"}>
              <span className="week__name">{name}</span>
              <span className="week__bar" aria-hidden="true">
                <i style={{ height: `${day.minor ?? 0}%` }} />
                {day.moderate && <i className="week__worse" style={{ height: `${day.moderate}%` }} />}
              </span>
              <b className="mono">{day.minor ? `${day.minor}%` : "<10%"}</b>
              <span className="sr-only">
                {day.minor ? " chance of at least minor impacts" : " chance of any impacts"}
                {extra.length > 0 && ": "}
              </span>
              {extra.map((line) => (
                <small key={line}>{line}</small>
              ))}
            </li>
          );
        })}
      </ol>
      <p className="week__note">
        Each day runs 6 a.m. to 6 a.m. The figure is the chance of at least minor impacts on the Weather Service's storm severity scale: minor
        means winter driving conditions; moderate, hazardous driving; major, dangerous or impossible driving.
      </p>
    </>
  );
}

function StormOdds({ days = [], outlook, week, town, now }: { days?: OddsDay[]; outlook?: Conditions["stormOutlook"]; week?: Conditions["weekAhead"]; town: string; now: number }) {
  const ahead = week ? weekDays(week, town, now) : [];
  const stirring = ahead.some((day) => day.minor || day.ice || day.blowing);
  const heavy = days.filter((day) => day.end * 1000 > now && Object.keys(day.odds).length > 0);
  // `through` is the end of the last day with a contour near the region; with none at all it is unknown.
  const live = outlook && !(outlook.through && outlook.through * 1000 <= now) ? outlook : null;
  const warned = live ? (live.towns[town] ?? []).filter((day) => day.end * 1000 > now && (day.snow || day.ice)) : [];
  const through = live?.through ? `through ${when(live.through, now)}` : "in the four-day outlook";
  if (heavy.length === 0 && warned.length === 0 && !stirring) {
    if (ahead.length >= 5)
      return (
        <p className="storms storms--quiet">
          <strong>No winter storm in sight for {town}</strong> through {when(ahead.at(-1)!.end, now)}: under a 10% chance of even minor
          impacts on any day. <span>Weather Prediction Center storm severity index</span>
        </p>
      );
    if (!live) return null;
    return (
      <p className="storms storms--quiet">
        <strong>No warning-level storm in sight for {town}</strong> {through}: under a 10% chance of snow or ice reaching Winter Storm
        Warning levels. <span>Weather Prediction Center Winter Storm Outlook, experimental</span>
      </p>
    );
  }
  const period = (day: { start: number; end: number }) => (
    <span className="odds__day">
      {day.start * 1000 <= now ? "Through" : `${when(day.start, now)} to`} {when(day.end, now)}
    </span>
  );
  const pips = (on: number, of: number) => (
    <span className="odds__pips" aria-hidden="true">
      {Array.from({ length: of }, (_, pip) => (
        <i key={pip} className={pip < on ? "on" : undefined} />
      ))}
    </span>
  );
  const chance = (label: string, percent: number | undefined) =>
    percent ? (
      <span className="odds__chip">
        <b>{label}</b>
        {pips(STORM_PIPS[percent] ?? 1, 4)}
        {percent}% or more
      </span>
    ) : null;
  return (
    <div className="odds">
      <h3>Storm odds for {town}</h3>
      {warned.length > 0 && (
        <>
          <h4>Chance of reaching Winter Storm Warning levels</h4>
          <ul>
            {warned.map((day) => (
              <li key={day.start}>
                {period(day)}
                {chance("Snow", day.snow)}
                {chance("Freezing rain", day.ice)}
              </li>
            ))}
          </ul>
        </>
      )}
      {live && warned.length === 0 && <p className="odds__quiet">No warning-level storm in sight {through}: under a 10% chance.</p>}
      {heavy.length > 0 && (
        <>
          <h4>{heavy.some((day) => day.odds.ice) ? "Chance of at least this much snow or ice" : "Chance of at least this much snow"}</h4>
          <ul>
            {heavy.map((day) => (
              <li key={day.start}>
                {period(day)}
                {(["4", "8", "12", "ice"] as const).flatMap((inches) => {
                  const band = day.odds[inches];
                  return band
                    ? [
                        <span key={inches} className="odds__chip">
                          <b className={inches === "ice" ? undefined : "mono"}>{inches === "ice" ? "¼″ of ice" : `${inches}″+`}</b>
                          {pips(PIPS[band], 3)}
                          {BAND[band]}
                        </span>,
                      ]
                    : [];
                })}
              </li>
            ))}
          </ul>
        </>
      )}
      {(warned.length > 0 || heavy.length > 0 || live) && (
        <p>Each line is the chance within the period shown · Weather Prediction Center{live ? "; its warning-level outlook is experimental" : ""}</p>
      )}
      {ahead.length >= 3 && <WeekAhead days={ahead} now={now} />}
    </div>
  );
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
          {vis.length > 0 && chill.feels < low.temp - 3 && ` · feels like ${chill.feels}°`}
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
      {/* Visibility only when there is something to say; otherwise the wind chill is the better fourth fact. */}
      {vis.length ? (
        <div className="stat stat--hot">
          <dt>Visibility</dt>
          <dd>Down to {Math.min(...vis.map((h) => h.vis!))} mi</dd>
          <dd className="stat__note">From about {when(vis[0]!.t, now)}</dd>
        </div>
      ) : (
        <div className={chill.feels <= 0 ? "stat stat--hot" : "stat"}>
          <dt>Feels like</dt>
          <dd>{chill.feels}°</dd>
          <dd className="stat__note">
            {chill.feels < chill.temp - 2 ? "Lowest wind chill" : "No wind chill to speak of"}, about {when(chill.t, now)}
          </dd>
        </div>
      )}
    </dl>
  );
}

function Chart({ hours, town, spans, now }: { hours: Hour[]; town: string; spans: AlertSpan[]; now: number }) {
  const width = PAD_X * 2 + hours.length * CELL;
  // The hour the reader is pointing at (mouse), tapped (touch) or stepped to (arrow keys).
  const [at, setAt] = useState<number | null>(null);
  const hourAt = (event: PointerEvent<SVGSVGElement>) => {
    const left = event.currentTarget.getBoundingClientRect().left;
    return Math.min(hours.length - 1, Math.max(0, Math.floor((event.clientX - left - PAD_X) / CELL)));
  };
  const onKey = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (event.key === "Escape") setAt(null);
    if (!step) return;
    event.preventDefault();
    setAt((current) => Math.min(hours.length - 1, Math.max(0, (current ?? (step > 0 ? -1 : hours.length)) + step)));
  };
  const read = at === null ? null : hours[at]!;
  // The tooltip sits over the hour's column; it follows the pointer, a tap and the arrow keys.
  const svg = useRef<SVGSVGElement>(null);
  const { tip, show, hide } = useTip<number>();
  useEffect(() => {
    const box = svg.current?.getBoundingClientRect();
    if (at === null || !box) return hide();
    show({ left: box.left + PAD_X + at * CELL, width: CELL, top: box.top + 4, bottom: box.bottom }, at);
  }, [at, show, hide]);
  // The tooltip closes itself on a scroll or a tap elsewhere: let go of the hour with it.
  useEffect(() => {
    if (tip === null) setAt(null);
  }, [tip]);
  const [plot, seen] = useSeen<HTMLDivElement>();
  const temps = hours.map((h) => h.temp);
  const hi = Math.max(...temps);
  const lo = Math.min(...temps);
  const tempY = (t: number) =>
    hi === lo ? (Y.tempTop + Y.tempBottom) / 2 : Y.tempTop + ((hi - t) / (hi - lo)) * (Y.tempBottom - Y.tempTop);
  const line = hours.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${tempY(h.temp).toFixed(1)}`).join(" ");
  const area = `${line} L${x(hours.length - 1).toFixed(1)},${Y.tempFloor} L${x(0).toFixed(1)},${Y.tempFloor} Z`;
  const peak = Math.max(...hours.map((h) => h.snow));
  // Bars are inches per hour; half an inch an hour fills the band unless it snows harder.
  const scale = Math.max(peak, 0.5);
  const band = Y.snowBottom - Y.snowTop;
  const barHeight = (s: number) => Math.max(MIN_BAR, (s / scale) * band);
  const total = hours.reduce((sum, h) => sum + h.snow, 0);
  const anySnow = hours.some((h) => h.snow >= 0.01);
  const freezing = tempY(32);

  // The coldest hour gets the label its nearest three-hour tick would have had.
  const coldest = temps.indexOf(lo);
  const ticks = hours.map((_, i) => i).filter((i) => i % TICK === 0);
  const nearest = ticks.reduce((a, b) => (Math.abs(b - coldest) < Math.abs(a - coldest) ? b : a));
  const labelled = ticks.map((i) => (i === nearest ? coldest : i));

  // Contiguous night runs, for the band behind the icons.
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
  // Each tick speaks for its three hours: the highest chance among them.
  const chance = (i: number) => Math.max(...hours.slice(i, i + TICK).map((h) => h.pop));

  const summary =
    `Hourly forecast for ${town}, ${hourLabel(hours[0]!.t)} ${weekday(hours[0]!.t)} to ` +
    `${hourLabel(hours.at(-1)!.t)} ${weekday(hours.at(-1)!.t)}. Temperatures from ${lo} to ${hi} degrees. ` +
    `Chance of precipitation up to ${Math.max(...hours.map((h) => h.pop))} percent. ` +
    (total >= 0.1 ? `${snowAmount(total)} of snow in total.` : anySnow ? "Only a trace of snow." : "No snow.");

  return (
    <div
      className="chart"
      tabIndex={0}
      role="group"
      aria-label="Hourly forecast chart, scrollable. Left and right arrows read each hour."
      onKeyDown={onKey}
      onBlur={() => setAt(null)}
    >
      <div className={seen ? "chart__body is-seen" : "chart__body"} style={{ width: width + 92 }} ref={plot}>
        <div className="chart__rows" aria-hidden="true">
          {ROWS.map((row) => (
            <span key={row.label} style={{ top: row.top }}>
              {row.label}
            </span>
          ))}
        </div>
        <svg
          ref={svg}
          data-tips
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={summary}
          onPointerMove={(event) => event.pointerType === "mouse" && setAt(hourAt(event))}
          onPointerLeave={(event) => event.pointerType === "mouse" && setAt(null)}
          onClick={(event) => setAt(hourAt(event as unknown as PointerEvent<SVGSVGElement>))}
        >
          <defs>
            <linearGradient id="chart-temp-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.16" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {nights.map(([from, to]) => (
            <rect
              key={from}
              className="chart__night"
              x={PAD_X + from * CELL}
              y={Y.nightTop}
              width={(to - from) * CELL}
              height={Y.nightBottom - Y.nightTop}
              rx="6"
            />
          ))}
          {spans.map((span) => (
            <g key={`${span.event}:${span.from}`} className={span.warning ? "chart__alert chart__alert--warning" : "chart__alert"}>
              <rect className="chart__alert-wash" x={PAD_X + span.from * CELL} y={0} width={(span.to - span.from) * CELL} height={HEIGHT} />
              <rect className="chart__alert-cap" x={PAD_X + span.from * CELL} y={0} width={(span.to - span.from) * CELL} height={4} rx="2" />
            </g>
          ))}
          {at !== null && <rect className="chart__cursor" x={PAD_X + at * CELL} y={6} width={CELL} height={HEIGHT - 6} rx="4" />}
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

          {ticks.map((i) => {
            const h = hours[i]!;
            return (
              <g key={h.t}>
                <g className={`chart__icon chart__icon--${h.wx}`} transform={`translate(${x(i) - 10}, ${Y.icon})`}>
                  <title>{WX_LABEL[h.wx]}</title>
                  <WxIcon wx={h.wx} day={h.day} />
                </g>
                <text className="chart__hour" x={x(i)} y={Y.hour}>
                  {hourLabel(h.t).replace(".m.", "").replace(" ", "")}
                </text>
              </g>
            );
          })}

          <path className="chart__area" d={area} />
          {lo < 32 && hi > 32 && (
            <g>
              <line className="chart__freeze" x1={PAD_X} x2={width - PAD_X} y1={freezing} y2={freezing} />
              <text className="chart__freeze-label" x={width - PAD_X - 2} y={freezing - 4}>
                32° freezing
              </text>
            </g>
          )}
          <path className="chart__temp" d={line} pathLength={1} />
          {labelled.map((i) => {
            const h = hours[i]!;
            const low = i === coldest;
            return (
              <g key={h.t}>
                <circle className={low ? "chart__dot chart__dot--low" : "chart__dot"} cx={x(i)} cy={tempY(h.temp)} r={low ? 4.2 : 3.2} />
                <text
                  className={low ? "chart__temp-label chart__temp-label--low" : "chart__temp-label"}
                  // "Low 7°" is wider than a plain reading: keep it inside the chart at either end.
                  x={low ? Math.min(Math.max(x(i), PAD_X + 22), width - PAD_X - 22) : x(i)}
                  y={low ? tempY(h.temp) + 18 : tempY(h.temp) - 9}
                >
                  {low ? `Low ${h.temp}°` : `${h.temp}°`}
                </text>
              </g>
            );
          })}

          <line className="chart__base" x1={PAD_X} x2={width - PAD_X} y1={Y.pop - 17} y2={Y.pop - 17} />
          {ticks.map((i) => {
            const pop = chance(i);
            return (
              <text
                key={hours[i]!.t}
                className={pop >= 50 ? "chart__pop chart__pop--likely" : pop >= 20 ? "chart__pop chart__pop--some" : "chart__pop"}
                x={x(i)}
                y={Y.pop}
              >
                {pop}%
              </text>
            );
          })}

          <line className="chart__base" x1={PAD_X} x2={width - PAD_X} y1={Y.snowBottom} y2={Y.snowBottom} />
          {!anySnow ? (
            <text className="chart__none" x={PAD_X + 6} y={Y.snowBottom - 9}>
              No snow in this forecast
            </text>
          ) : (
            hours.map((h, i) =>
              h.snow >= 0.01 ? (
                <rect
                  key={h.t}
                  className={h.snow < 0.1 ? "chart__snow chart__snow--trace" : "chart__snow"}
                  x={PAD_X + i * CELL + 3}
                  y={Y.snowBottom - barHeight(h.snow)}
                  width={CELL - 6}
                  height={barHeight(h.snow)}
                  rx="2"
                  style={{ animationDelay: `${150 + i * 14}ms` }}
                >
                  <title>{`${hourLabel(h.t)}: ${h.snow < 0.1 ? "under 0.1" : h.snow.toFixed(1)} in. of snow`}</title>
                </rect>
              ) : null,
            )
          )}

          {ticks.map((i) => {
            const h = hours[i]!;
            return h.gust !== null ? (
              <text key={h.t} className={h.gust >= 25 ? "chart__gust chart__gust--strong" : "chart__gust"} x={x(i)} y={Y.gust}>
                {h.gust}
              </text>
            ) : null;
          })}
        </svg>
      </div>
      {read && (
        <p className="sr-only" aria-live="polite">
          <strong>{when(read.t, now)}</strong>
          <span>{WX_LABEL[read.wx]}</span>
          <span>
            <b className="mono">{read.temp}°</b>
            {read.feels < read.temp - 2 && ` feels like ${read.feels}°`}
          </span>
          <span>
            <b className="mono">{read.pop}%</b> chance
          </span>
          {read.snow >= 0.01 && (
            <span>
              <b className="mono">{read.snow < 0.1 ? "under 0.1″" : `${read.snow.toFixed(1)}″`}</b> snow this hour
            </span>
          )}
          {read.gust !== null && (
            <span>
              gusts <b className="mono">{read.gust}</b> mph
            </span>
          )}
          {read.vis !== null && read.vis < 3 && (
            <span>
              visibility <b className="mono">{read.vis}</b> mi
            </span>
          )}
          {spans.filter((span) => at! >= span.from && at! < span.to).map((span) => (
            <span key={span.event} className={span.warning ? "chart__read-alert chart__read-alert--warning" : "chart__read-alert"}>
              {span.event}
            </span>
          ))}
        </p>
      )}
      {read && tip && (
        <ChartTip spot={tip.spot} kicker={when(read.t, now)} title={WX_LABEL[read.wx]}>
          <TipRow label={read.feels < read.temp - 2 ? `Feels like ${read.feels}°` : "Temperature"} value={`${read.temp}°`} />
          <TipRow label="Chance of snow or rain" value={`${read.pop}%`} />
          {read.snow >= 0.01 && <TipRow color={SNOW_STEPS[snowStep(read.snow)]!.color} label="Snow this hour" value={read.snow < 0.1 ? "<0.1″" : `${read.snow.toFixed(1)}″`} />}
          {read.gust !== null && <TipRow label="Gusts" value={`${read.gust} mph`} />}
          {read.vis !== null && read.vis < 3 && <TipRow label="Visibility" value={`${read.vis} mi`} />}
          {spans.filter((span) => at! >= span.from && at! < span.to).map((span) => (
            <span key={span.event} className="snowtip__note">
              {span.event}
            </span>
          ))}
        </ChartTip>
      )}
      <p className="chart__key">
        {spans.map((span) => (
          <span key={`${span.event}:${span.from}`}>
            <i className={span.warning ? "key key--alert key--warning" : "key key--alert"} /> {span.event}
            {span.to < hours.length ? ` until ${when(span.ends, now)}` : " through these hours"}
          </span>
        ))}
        <span>
          <i className="key key--night" /> After dark
        </span>
        {anySnow && (
          <span>
            <i className={peak < 0.1 ? "key key--snow key--trace" : "key key--snow"} />{" "}
            {peak < 0.1 ? "Light snow, under 0.1″ an hour" : `Snow, up to ${peak.toFixed(1)}″ an hour`}
          </span>
        )}
        <span>Percentages are the highest chance in each three hours</span>
        <span className="chart__hint">Point at or tap an hour for its figures</span>
      </p>
    </div>
  );
}

export function Outlook({ towns, start = HOME, onRoute, places, reports = [], odds = {}, storms, week, forecasters, impact, alerts = [], now }: Props) {
  const names = Object.keys(towns);
  const [picked, setPicked] = useState(start);
  const town = towns[picked] ? picked : towns[HOME] ? HOME : names[0]!;
  const hours = towns[town]!;
  const first = onRoute.filter((name) => towns[name]);
  const rest = names.filter((name) => !first.includes(name)).sort((a, b) => a.localeCompare(b));
  return (
    <section className="section outlook" aria-labelledby="outlook-title">
      <div className="section__head">
        <h2 id="outlook-title">
          The next {hours.length} hours in{" "}
          {names.length > 1 ? (
            <select
              className="town-pick"
              aria-label="Town for the forecast"
              value={town}
              onChange={(event) => {
                setPicked(event.target.value);
                track("forecast_town", { town: event.target.value });
              }}
            >
              {first.length > 0 && (
                <optgroup label="On this route">
                  {first.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </optgroup>
              )}
              <optgroup label={first.length ? "Other towns" : "Towns"}>
                {rest.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </optgroup>
            </select>
          ) : (
            town
          )}
        </h2>
        <p className="section__note">National Weather Service forecast</p>
      </div>
      {/* The storm severity index is read at Wausau only. */}
      {town === HOME && impact.length > 0 && <Impact impact={impact} />}
      <Stats hours={hours} now={now} />
      <Chart
        key={town}
        hours={hours}
        town={town}
        spans={alertSpans(alerts, places[town] ? countyAt(places[town].lat, places[town].lon) : null, hours)}
        now={now}
      />
      {forecasters && <KeyMessages said={forecasters} town={town} now={now} />}
      <StormOdds days={odds[town]} outlook={storms} week={week} town={town} now={now} />
      {names.length > 1 && (
        <SnowGrid
          towns={towns}
          places={places}
          reports={reports}
          onRoute={onRoute}
          picked={town}
          onPick={(name) => {
            setPicked(name);
            track("forecast_town", { town: name, from: "grid" });
          }}
          now={now}
        />
      )}
    </section>
  );
}
