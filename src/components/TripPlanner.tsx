import { useEffect, useMemo, useState } from "react";
import { shareUrl } from "../host";
import { track } from "../analytics";
import {
  CONDITION_COLOR,
  CONDITION_ORDER,
  CONDITION_TEXT,
  WX_LABEL,
  clock,
  dayKey,
  eventLabel,
  hourLabel,
  inEffect,
  isUrgent,
  weekday,
  when,
} from "../conditions";
import { TRIP_MPH, departures, isWet, planTrip, tripFlags, tripFromHash, tripHash, tripTowns, turningPoint, type TripLeg } from "../trip";
import { SNOW_STEPS, snowStep } from "../snow";
import { ChartTip, TipRow, useTip } from "./ChartTip";
import type { Conditions, Hour } from "../types";
import { WxIcon } from "./icons";

interface Props {
  data: Conditions;
  towns: Record<string, Hour[]>;
  /** The town the reader starts from, as picked above the cards. */
  origin: string;
  now: number;
  /** The far end of the route on screen: a sensible first destination. */
  suggested: string | null;
  /** True while the map is showing a trip in place of the selected area. */
  mapped: boolean;
  /** Put this trip on the map (and keep it current while the towns change). */
  onMap: (view: TripView, scroll: boolean) => void;
  /** The page was opened from a link to a trip. */
  onLinked: () => void;
}

/** What the map needs to draw a trip: the stretches driven, and a name for it. */
export interface TripView {
  label: string;
  ids: number[];
}

const LIST = new Intl.ListFormat("en-US", { type: "conjunction" });
const pct = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

function duration(seconds: number): string {
  const minutes = Math.max(5, Math.round(seconds / 300) * 5);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} minutes` : m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

function Weather({ hour, known }: { hour: Hour | null; known: boolean }) {
  if (!hour) return <span className="trip__wx trip__wx--none">{known ? "Beyond the forecast" : "No forecast here"}</span>;
  const wet = hour.snow >= 0.05 || hour.wx === "snow" || hour.wx === "mix" || hour.wx === "ice";
  return (
    <span className={wet ? "trip__wx trip__wx--snow" : "trip__wx"}>
      <WxIcon wx={hour.wx} day={hour.day} size={18} />
      {hour.temp}° · {WX_LABEL[hour.wx]}
      {hour.pop >= 20 && ` · ${hour.pop}% chance`}
    </span>
  );
}

function LegBar({ leg }: { leg: TripLeg }) {
  // Worst drawn last so an overlap never hides the more serious report.
  const spans = [...leg.spans].sort((a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition));
  return (
    <span className="strip strip--mini trip__bar" aria-hidden="true">
      <span className="strip__track">
        {spans.map((span, index) => (
          <span
            key={index}
            className="strip__span"
            style={{ left: pct(span.from), width: pct(Math.max(span.to - span.from, 0.004)), background: CONDITION_COLOR[span.condition] }}
          />
        ))}
      </span>
    </span>
  );
}

/** Pick two towns and a time to leave: the roads between them now, and the weather at each town as you would pass it. */
export function TripPlanner({ data, towns, origin: home, now, suggested, mapped, onMap, onLinked }: Props) {
  const names = useMemo(() => tripTowns(data.areas), [data.areas]);
  // A link to a trip ("#trip=marshfield:green-bay") opens on it.
  const [linked] = useState(() => tripFromHash(window.location.hash, names));
  const [from, setFrom] = useState(linked?.from ?? home);
  const [to, setTo] = useState<string | null>(linked?.to ?? null);
  const [ahead, setAhead] = useState(0); // hours from now
  const [copied, setCopied] = useState(false);
  const leaveTip = useTip<number>();
  // On a phone the town-by-town steps wait for a tap, unless the reader came for this trip or has picked one.
  const [steps, setSteps] = useState(() => linked !== null || window.matchMedia("(min-width: 700px)").matches);
  useEffect(() => {
    if (linked) onLinked();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const origin = names.includes(from) ? from : (names[0] ?? "");
  const fallback = suggested && suggested !== origin && names.includes(suggested) ? suggested : (names.find((n) => n !== origin) ?? "");
  const destination = to && names.includes(to) && to !== origin ? to : fallback;
  const thisHour = Math.floor(now / 3_600_000) * 3600;
  const leave = ahead === 0 ? Math.floor(now / 1000) : thisHour + ahead * 3600;
  const trip = names.length < 2 ? null : planTrip(data.areas, data.events, towns, origin, destination, leave);
  const view: TripView | null = trip && {
    label: `${origin} to ${destination}`,
    ids: [...new Set(trip.legs.flatMap((leg) => leg.segmentIds))],
  };
  // While the map shows a trip, it follows the towns picked here.
  const viewKey = view ? `${view.label}:${view.ids.join()}` : "";
  useEffect(() => {
    if (mapped && view) onMap(view, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey]);
  if (names.length < 2) return null;

  const share = async () => {
    const url = shareUrl(tripHash(origin, destination));
    track("trip_share");
    try {
      if (navigator.share) {
        await navigator.share({ title: `Road conditions: ${origin} to ${destination}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (error) {
      if ((error as Error).name !== "AbortError") window.prompt("Copy this link", url);
    }
  };
  const time = (unix: number) => (dayKey(unix) === dayKey(now / 1000) ? clock(unix) : `${clock(unix)} ${weekday(unix)}`);
  const changed = (what: string) => {
    setSteps(true);
    track("trip_plan", { changed: what });
  };

  // The same drive for each of the next 24 departure hours, by forecast weather alone.
  const hasTrip = trip !== null;
  const leaving = useMemo(
    () => (hasTrip ? departures(data.areas, towns, origin, destination, [Math.floor(now / 1000), ...Array.from({ length: 24 }, (_, i) => thisHour + (i + 1) * 3600)]) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.areas, towns, origin, destination, thisHour, hasTrip],
  );
  const turn = turningPoint(leaving);
  const flags = trip ? tripFlags(trip, origin) : [];
  const urgent = trip?.events.filter(isUrgent) ?? [];
  const closedNow = trip?.events.filter((e) => e.planned && e.fullClosure && inEffect(e, now)) ?? [];
  const snowy = trip?.legs.filter((leg) => leg.weather && (leg.weather.snow >= 0.05 || leg.weather.wx === "snow")).map((leg) => leg.to) ?? [];

  return (
    <section className="section trip" aria-labelledby="trip-title">
      <div className="section__head">
        <h2 id="trip-title">Plan a trip</h2>
        <p className="section__note">Roads now, weather when you get there</p>
      </div>
      <form className="trip__form" onSubmit={(event) => event.preventDefault()}>
        <label>
          From
          <select value={origin} onChange={(e) => (setFrom(e.target.value), changed("from"))}>
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="trip__swap"
          aria-label="Swap start and destination"
          onClick={() => (setFrom(destination), setTo(origin), changed("swap"))}
        >
          ⇄
        </button>
        <label>
          To
          <select value={destination} onChange={(e) => (setTo(e.target.value), changed("to"))}>
            {names
              .filter((name) => name !== origin)
              .map((name) => (
                <option key={name}>{name}</option>
              ))}
          </select>
        </label>
        <label>
          Leaving
          <select value={ahead} onChange={(e) => (setAhead(Number(e.target.value)), changed("leaving"))}>
            <option value={0}>Now</option>
            {Array.from({ length: 24 }, (_, i) => i + 1).map((hours) => {
              const unix = thisHour + hours * 3600;
              return (
                <option key={hours} value={hours}>
                  {hourLabel(unix)} {dayKey(unix) === dayKey(now / 1000) ? "today" : weekday(unix)}
                </option>
              );
            })}
          </select>
        </label>
      </form>

      {!trip ? (
        <p className="trip__none">
          There is no direct drive between those two towns on the highways this page follows, so it cannot report on that trip.
          Try the map above: every reported highway in the ten counties is on it.
        </p>
      ) : (
        <div className="trip__result" aria-live="polite">
          <p className="trip__summary">
            <span className="pill pill--lg" style={{ background: CONDITION_COLOR[trip.worst], color: CONDITION_TEXT[trip.worst] }}>
              {trip.worst}
            </span>
            <span>
              <strong>
                About {Math.round(trip.miles)} miles, {duration(trip.arrive - trip.leave)}
              </strong>{" "}
              at normal highway speed, arriving about {time(trip.arrive).replace(/\.$/, "")}.{" "}
              {trip.worst === "Normal"
                ? "Every reported stretch is in good winter driving condition."
                : trip.worst === "No Report"
                  ? "511 has no winter report for these highways right now."
                  : `The worst stretch reported on the way is ${trip.worst.toLowerCase()}.`}
              {snowy.length > 0 && ` Snow is forecast around ${LIST.format(snowy)} as you pass.`}
            </span>
          </p>
          {(urgent.length > 0 || closedNow.length > 0) && (
            <ul className="trip__events">
              {[...urgent, ...closedNow].slice(0, 4).map((event) => (
                <li key={event.id}>
                  <strong>{eventLabel(event, now)}:</strong> {event.description}
                </li>
              ))}
            </ul>
          )}
          {flags.length > 0 && (
            <ul className="trip__flags">
              {flags.map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          )}
          {turn && (
            <div className="leave">
              <p className="leave__title">
                <strong>
                  {turn.kind === "arrives"
                    ? `Snow reaches this drive for anyone leaving from about ${when(turn.at.leave, now).replace(/\.$/, "")}.`
                    : `The forecast is dry for this drive if you leave from about ${when(turn.at.leave, now).replace(/\.$/, "")}.`}
                </strong>{" "}
                Weather only: roads can stay bad after the snow stops.
              </p>
              <div className="leave__strip" role="group" aria-label="Forecast snow on this drive, by the hour you leave" data-tips onPointerLeave={(e) => e.pointerType === "mouse" && leaveTip.hide()}>
                {leaving.map((d) => (
                  <button
                    key={d.ahead}
                    type="button"
                    className={d.ahead === ahead ? "leave__cell leave__cell--on" : "leave__cell"}
                    aria-pressed={d.ahead === ahead}
                    style={!d.known ? undefined : d.ice ? { background: "#b26a00" } : isWet(d) ? { background: SNOW_STEPS[snowStep(d.snow)]!.color } : undefined}
                    onPointerEnter={(event) => leaveTip.show(event.currentTarget, d.ahead)}
                    onFocus={(event) => leaveTip.show(event.currentTarget, d.ahead)}
                    onBlur={leaveTip.hide}
                    aria-label={`Leave ${d.ahead === 0 ? "now" : when(d.leave, now)}: ${!d.known ? "beyond the forecast" : d.ice ? "ice possible" : isWet(d) ? "snow on the drive" : "no snow forecast"}`}
                    onClick={() => (setAhead(d.ahead), changed("leaving_strip"))}
                  />
                ))}
              </div>
              {leaveTip.tip &&
                leaving
                  .filter((d) => d.ahead === leaveTip.tip!.data)
                  .map((d) => (
                    <ChartTip key={d.ahead} spot={leaveTip.tip!.spot} kicker="If you leave" title={d.ahead === 0 ? "Now" : when(d.leave, now)}>
                      {!d.known ? (
                        <TipRow label="Beyond the forecast" quiet />
                      ) : d.ice ? (
                        <TipRow color="#b26a00" label="Ice possible on the drive" />
                      ) : isWet(d) ? (
                        <TipRow color={SNOW_STEPS[snowStep(d.snow)]!.color} label="Snow on the drive, up to" value={`${d.snow < 0.1 ? "<0.1" : d.snow.toFixed(1)}″/hr`} />
                      ) : (
                        <TipRow label="No snow forecast on the drive" quiet />
                      )}
                      <span className="snowtip__note">Weather only, not road conditions</span>
                    </ChartTip>
                  ))}
              {leaving.length > 12 && (
                <p className="leave__rows" aria-hidden="true">
                  Top row from now · bottom row from {when(leaving[12]!.leave, now)}
                </p>
              )}
              <p className="leave__axis" aria-hidden="true">
                <span>Leave now</span>
                <span>{leaving.length > 12 && when(leaving[12]!.leave, now)}</span>
                <span>{when(leaving.at(-1)!.leave, now)}</span>
              </p>
            </div>
          )}
          <details className="trip__fold" open={steps} onToggle={(event) => setSteps(event.currentTarget.open)}>
            <summary>The drive, town by town</summary>
          <ol className="trip__steps">
            <li className="trip__stop">
              <span className="trip__time mono">{time(trip.leave)}</span>
              <span className="trip__town">Leave {origin}</span>
              <Weather hour={trip.startWeather} known={origin in towns} />
            </li>
            {trip.legs.map((leg) => (
              <li key={`${leg.from}-${leg.to}`} className="trip__stop">
                <span className="trip__leg">
                  <span className="mono">
                    {leg.area.via} · {Math.round(leg.miles)} mi
                  </span>
                  <LegBar leg={leg} />
                  <span className="trip__cond">
                    {leg.worst === "No Report"
                      ? "No report"
                      : leg.spans.some((span) => span.condition === "No Report")
                        ? `${leg.worst} where reported`
                        : leg.worst}
                  </span>
                </span>
                <span className="trip__time mono">{time(leg.arrive)}</span>
                <span className="trip__town">{leg.to}</span>
                <Weather hour={leg.weather} known={leg.to in towns} />
              </li>
            ))}
          </ol>
          </details>
          <p className="trip__actions">
            <button
              type="button"
              className="share"
              aria-pressed={mapped}
              onClick={() => {
                track("trip_on_map");
                onMap(view!, true);
              }}
            >
              {mapped ? "Showing on the map" : "Show this trip on the map"}
            </button>
            <button type="button" className="share" onClick={share}>
              {copied ? "Link copied" : "Share this trip"}
            </button>
          </p>
          <p className="trip__caveat">
            Road conditions are 511 Wisconsin’s latest report, not a forecast, and can change before you leave. Weather is the
            National Weather Service forecast for the hour you would reach each town. Times assume about {TRIP_MPH} mph; allow more
            in snow.
          </p>
        </div>
      )}
    </section>
  );
}
