import { useState, type PointerEvent } from "react";
import { ago, dayKey, hourLabel, snowAmount, snowShort, weekday, when } from "../conditions";
import { ICE_COLOR, SNOW_STEPS, TRACE, snowStep } from "../snow";
import type { Hour, SnowReport } from "../types";
import { ChartTip, TipRow, useTip } from "./ChartTip";

export { SNOW_STEPS, snowStep };
const ICE = ICE_COLOR;

const HOUR_OF_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" });
const short = (unix: number) => hourLabel(unix).replace(".m.", "").replace(" ", "").replace("midnight", "12a");

interface Props {
  /** Hourly forecasts by town. */
  towns: Record<string, Hour[]>;
  /** Where each town is, to list them north to south. */
  places: Record<string, { lat: number; lon: number }>;
  /** Snow measured on the ground in the last two days. */
  reports: SnowReport[];
  /** Towns on the route on screen. */
  onRoute: string[];
  /** The town the chart above is showing. */
  picked: string;
  onPick: (town: string) => void;
  now: number;
}

/** What one row says in words, for a screen reader and the row's tooltip. */
export function snowSentence(town: string, hours: Hour[], nowMs: number): string {
  const wet = hours.filter((h) => h.snow >= TRACE || h.ice > 0);
  if (wet.length === 0) return `${town}: no snow in the forecast.`;
  const total = hours.reduce((sum, h) => sum + h.snow, 0);
  const peak = hours.reduce((a, b) => (b.snow > a.snow ? b : a));
  const ice = hours.some((h) => h.ice > 0);
  const amount = total < 0.1 ? "a trace of snow" : snowAmount(total);
  return (
    `${town}: ${amount}${ice ? ", with ice possible" : ""}, from ${when(wet[0]!.t, nowMs)} to ${when(wet.at(-1)!.t + 3600, nowMs)}` +
    (peak.snow >= 0.1 ? `, heaviest about ${when(peak.t, nowMs)}.` : ".")
  );
}

/** A report this close to a town speaks for it. */
const NEAR_MILES = 6;

/** The latest snow measured near a town, or undefined. */
export function measuredNear(place: { lat: number; lon: number } | undefined, reports: SnowReport[]): SnowReport | undefined {
  if (!place) return undefined;
  const rad = Math.PI / 180;
  const miles = (r: SnowReport) => Math.hypot((r.lon - place.lon) * rad * Math.cos(place.lat * rad), (r.lat - place.lat) * rad) * 3958.8;
  return reports.filter((r) => miles(r) <= NEAR_MILES).sort((a, b) => b.at - a.at || miles(a) - miles(b))[0];
}

const SHORT = 7;

/**
 * The towns a phone shows first: the route on screen, the town charted above and Wausau. With no
 * route (the county, the region), an even spread from north to south instead. `every` is in order.
 */
export function shortList(every: string[], onRoute: string[], picked: string): string[] {
  const keep = new Set([...onRoute, picked, "Wausau"].filter((name) => every.includes(name)));
  if (keep.size < 4) {
    for (let i = 0; i < SHORT; i++) keep.add(every[Math.round((i * (every.length - 1)) / (SHORT - 1))]!);
  }
  return every.filter((name) => keep.has(name));
}

/**
 * Every town's hourly snowfall on one grid, north to south, so a reader can see where a
 * storm arrives first, when it peaks and when it clears. Shown only when some town has snow coming.
 */
export function SnowGrid({ towns, places, reports, onRoute, picked, onPick, now }: Props) {
  const [all, setAll] = useState(() => !window.matchMedia("(max-width: 699px)").matches);
  const { tip: tipped, show, hide } = useTip<{ town: string; i: number }>();
  const tip = tipped?.data;
  const every = Object.keys(towns).sort((a, b) => (places[b]?.lat ?? 0) - (places[a]?.lat ?? 0) || a.localeCompare(b));
  const names = all ? every : shortList(every, onRoute, picked);
  const axis = towns[picked] ?? towns[every[0] ?? ""] ?? [];
  const anySnow = every.some((name) => towns[name]!.some((h) => h.snow >= 0.05 || h.ice > 0));
  if (!anySnow || axis.length === 0) return null;
  const anyIce = every.some((name) => towns[name]!.some((h) => h.ice > 0));
  // Where a town has measured snow, the grid gains a last column for it. It has no width on a
  // phone (see the stylesheet), where the measurement runs under the row instead.
  const anyMeasured = names.some((name) => measuredNear(places[name], reports));
  const columns = {
    gridTemplateColumns: `var(--snowgrid-name) repeat(${axis.length}, minmax(0, 1fr)) var(--snowgrid-total)${anyMeasured ? " var(--snowgrid-measured)" : ""}`,
  };
  const midnight = (unix: number) => Number(HOUR_OF_DAY.format(unix * 1000)) === 0;
  const ticked = (unix: number) => Number(HOUR_OF_DAY.format(unix * 1000)) % 6 === 0;

  const point = (event: PointerEvent<HTMLUListElement>) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (!cell) return hide();
    const next = { town: cell.dataset.town!, i: Number(cell.dataset.i) };
    if (tip?.town !== next.town || tip.i !== next.i) show(cell, next);
  };
  const tipHours = tip ? towns[tip.town] : undefined;
  const tipSlot = tip ? axis[tip.i] : undefined;
  const tipHour = tipSlot && tipHours?.find((h) => h.t === tipSlot.t);
  const soFar = tipSlot && tipHours ? tipHours.filter((h) => h.t <= tipSlot.t).reduce((sum, h) => sum + h.snow, 0) : 0;
  const tipTotal = tipHours ? tipHours.reduce((sum, h) => sum + h.snow, 0) : 0;
  const inches = (n: number) => (n < 0.1 ? "<0.1″" : `${n.toFixed(1)}″`);

  return (
    <div className="snowgrid">
      <div className="snowgrid__head">
        <h3>When the snow reaches each town</h3>
        <p>
          {names.length < every.length ? "This route's towns" : "Towns"} north to south · each square is one hour
        </p>
      </div>
      <div className="snowgrid__axis" style={columns} aria-hidden="true">
        <span />
        {axis.map((h, i) => (
          <span key={h.t} className={midnight(h.t) && i > 0 ? "snowgrid__tick snowgrid__tick--day" : "snowgrid__tick"}>
            {/* No "Today" when midnight is a few squares on: the two day names would run together. */}
            {(i === 0 ? !axis.slice(1, 6).some((next) => midnight(next.t)) : midnight(h.t)) && axis.length - i >= 5 && (
              <b>{dayKey(h.t) === dayKey(now / 1000) ? "Today" : weekday(h.t)}</b>
            )}
            {tip?.i === i ? (
              <i className="snowgrid__at">{short(h.t)}</i>
            ) : (
              // The hour under the pointer is named in the axis: its neighbors' labels step aside.
              ticked(h.t) && i > 0 && axis.length - i >= 2 && !(tip && Math.abs(tip.i - i) < 3) && <i>{short(h.t)}</i>
            )}
          </span>
        ))}
        <span className="snowgrid__sum">Total</span>
        {anyMeasured && <span className="snowgrid__sum snowgrid__sum--measured">Measured</span>}
      </div>
      <ul className="snowgrid__rows" onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === "mouse" && hide()} data-tips>
        {names.map((name) => {
          const hours = towns[name]!;
          const byTime = new Map(hours.map((h) => [h.t, h]));
          const total = hours.reduce((sum, h) => sum + h.snow, 0);
          const measured = measuredNear(places[name], reports);
          const fallen = measured && `${measured.inches}″ measured ${ago(measured.at, now)}`;
          const sentence = snowSentence(name, hours, now) + (fallen ? ` Already on the ground: ${fallen}.` : "");
          return (
            <li key={name} className={`snowgrid__row${name === picked ? " snowgrid__row--picked" : ""}${tip?.town === name ? " snowgrid__row--at" : ""}`} style={columns}>
              <button
                type="button"
                className={onRoute.includes(name) ? "snowgrid__town snowgrid__town--route" : "snowgrid__town"}
                aria-pressed={name === picked}
                title={`Show ${name}'s forecast above`}
                onClick={() => onPick(name)}
              >
                {name}
                <span className="sr-only">. {sentence}</span>
              </button>
              {axis.map((slot, i) => {
                const h = byTime.get(slot.t);
                const icy = h !== undefined && h.ice > 0;
                const snowing = h !== undefined && h.snow >= TRACE;
                const edge = midnight(slot.t) && i > 0 ? " snowgrid__cell--day" : "";
                return (
                  <span
                    key={slot.t}
                    aria-hidden="true"
                    data-town={name}
                    data-i={i}
                    className={`snowgrid__cell${edge}${tip?.i === i ? (tip.town === name ? " snowgrid__cell--on" : " snowgrid__cell--col") : ""}`}
                    style={icy ? { background: ICE } : snowing ? { background: SNOW_STEPS[snowStep(h.snow)]!.color } : undefined}
                  />
                );
              })}
              <span className="snowgrid__sum mono" aria-hidden="true">
                {total < 0.1 ? "–" : snowShort(total)}
              </span>
              {measured && (
                <span className="snowgrid__fallen" aria-hidden="true" title={`Measured ${ago(measured.at, now)}${measured.place ? `, ${measured.place}` : ""}`}>
                  <b className="mono">{measured.inches}″</b> <span className="snowgrid__word">measured </span>
                  {ago(measured.at, now)}
                  {measured.place && measured.place.toLowerCase() !== name.toLowerCase() && <span className="snowgrid__word"> · {measured.place}</span>}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {tipped && tip && tipSlot && (
        <ChartTip spot={tipped.spot} kicker={when(tipSlot.t, now)} title={tip.town}>
          {tipHour && tipHour.ice > 0 ? (
            <TipRow color={ICE} label="Ice possible" />
          ) : tipHour && tipHour.snow >= TRACE ? (
            <TipRow color={SNOW_STEPS[snowStep(tipHour.snow)]!.color} label="Snow this hour" value={inches(tipHour.snow)} />
          ) : (
            <TipRow label="No snow this hour" quiet />
          )}
          {tipHour && (
            <span className="snowtip__more mono">
              {Math.round(tipHour.temp)}°{tipHour.gust !== null && tipHour.gust >= 20 ? ` · gusts ${Math.round(tipHour.gust)} mph` : ""}
            </span>
          )}
          {tipTotal >= 0.1 && (
            <span className="snowtip__sofar">
              <span className="snowtip__bar">
                <span style={{ width: `${Math.min(100, (soFar / tipTotal) * 100)}%` }} />
              </span>
              <b className="mono">{soFar < 0.05 ? "0″" : inches(soFar)}</b> of {inches(tipTotal)} by then
            </span>
          )}
        </ChartTip>
      )}
      {(names.length < every.length || (all && window.matchMedia("(max-width: 699px)").matches)) && (
        <button type="button" className="snowgrid__more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer towns" : `Show all ${every.length} towns`}
        </button>
      )}
      <p className="snowgrid__key">
        {SNOW_STEPS.map((step) => (
          <span key={step.label}>
            <i className="key" style={{ background: step.color }} /> {step.label}
          </span>
        ))}
        {anyIce && (
          <span>
            <i className="key" style={{ background: ICE }} /> Ice possible
          </span>
        )}
        {anyMeasured && <span>Measured: reported to the Weather Service within {NEAR_MILES} miles</span>}
      </p>
    </div>
  );
}
