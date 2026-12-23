import { pavement } from "../pavement";
import { CONDITION_COLOR, CONDITION_ORDER, CONDITION_TEXT, REGION_ID, snowAhead, snowShort } from "../conditions";
import { useEffect, useState } from "react";
import { HOME_TOWN } from "../origin";
import { driveTime, routeMiles } from "../trip";
import type { Area, Hour, Segment } from "../types";
import { SnowflakeIcon } from "./icons";
import { RouteThumb } from "./RouteThumb";

interface Props {
  areas: Area[];
  segments: Segment[];
  /** The town the reader starts from, and every town they could pick instead. */
  origin: string;
  towns: string[];
  onOrigin: (name: string) => void;
  /** A planned trip is what the map is lighting, not the picked card. */
  tripOnMap: boolean;
  /** Areas whose condition changed in a report that arrived in the last two minutes. */
  changed: string[];
  selected: string;
  onSelect: (id: string) => void;
  /** The card under the pointer or keyboard focus, so the map can preview it. */
  onHover: (id: string | null) => void;
  /** Phones only: the map sits further down the page. */
  onShowMap: () => void;
  /** The picked route's detail sits under all the cards. */
  onShowDetail: () => void;
  /** Wausau's hourly forecast, for the county card. */
  outlook: Hour[] | null;
}

const plural = (count: number, noun: string, many = `${noun}s`) => `${count} ${count === 1 ? noun : many}`;

export function problems(area: Area): string[] {
  const parts: string[] = [];
  if (area.worst !== "Normal" && area.worst !== "No Report") {
    // A route's miles are an estimate and 511's stretches run past its ends, so "41 mi" of a
    // 38-mile drive can happen. When nearly all of it is in one condition, say that instead.
    const reported = Object.values(area.miles).reduce((sum, m) => sum + m, 0);
    const worst = area.miles[area.worst];
    const label = area.worst.toLowerCase();
    parts.push(
      area.strip && reported > 0 && worst / reported >= 0.9
        ? `${label.charAt(0).toUpperCase()}${label.slice(1)} the whole way`
        : `${Math.round(worst)} mi ${label}`,
    );
  }
  if (area.closureCount > 0) parts.push(plural(area.closureCount, "closure"));
  if (area.incidentCount > 0) parts.push(plural(area.incidentCount, "crash", "crashes"));
  if (area.closedNowCount > 0) parts.push(`${area.closedNowCount} closed now (scheduled)`);
  if (area.scheduledClosureCount > 0) parts.push(`${area.scheduledClosureCount} scheduled`);
  if (area.alertCount > 0) parts.push("weather alert");
  return parts;
}

/** The most snow in the next 24 hours: along a route, or in Wausau for the county. Ten counties share no one forecast. */
function snowFor(area: Area, outlook: Hour[] | null): { inches: number; town: string } | null {
  if (area.id === REGION_ID) return null;
  return (
    snowAhead(area) ??
    (outlook ? { inches: outlook.slice(0, 24).reduce((sum, h) => sum + h.snow, 0), town: "Wausau" } : null)
  );
}

/** What the card says under its bar. A card with nothing to report says so in one line, so the ones with news stand out. */
function Report({ area, outlook, active }: { area: Area; outlook: Hour[] | null; active: boolean }) {
  const parts = problems(area);
  const ahead = snowFor(area, outlook);
  const snowy = ahead !== null && ahead.inches >= 0.1;
  const tag = active && <span className="route__on">On the map</span>;
  if (parts.length === 0 && !snowy) {
    return (
      <span className="route__detail route__detail--quiet">
        <span>
          {area.worst === "No Report"
            ? "No report from 511"
            : ahead
              ? "No problems · no snow expected"
              : "No problems reported"}
        </span>
        {tag}
      </span>
    );
  }
  return (
    <>
      <span className={parts.length ? "route__detail route__detail--news" : "route__detail"}>
        <span>{parts.length ? parts.join(" · ") : area.worst === "No Report" ? "No report from 511" : "No problems reported"}</span>
        {tag}
      </span>
      {ahead &&
        (snowy ? (
          <span className="route__snow route__snow--some">
            <SnowflakeIcon size={14} />
            {area.strip
              ? `Up to ${snowShort(ahead.inches)} of snow ahead · ${ahead.town}`
              : `${snowShort(ahead.inches)} of snow in the next 24 hrs`}
          </span>
        ) : (
          <span className="route__snow">No snow forecast, next 24 hrs</span>
        ))}
    </>
  );
}

/** How many trips from another town show before "Show more". */
const NEAREST = 6;

const GROUPS: { id: Area["group"]; title: string }[] = [
  { id: "area", title: "The whole area" },
  { id: "near", title: "Nearby towns" },
  { id: "far", title: "Longer trips" },
];

export function RouteCards(props: Props) {
  const { areas, segments, origin, towns, onOrigin, tripOnMap, changed, selected, onSelect, onHover, onShowMap, onShowDetail, outlook } = props;
  // From another town the list can run to a dozen trips: show the nearest few, and the rest on request.
  // The picked trip always shows, so a link to a far one opens the list.
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [origin]);
  const trips = origin === HOME_TOWN ? [] : areas.filter((area) => area.strip);
  // One card over is not worth a button.
  const extra = trips.length > NEAREST + 1 ? trips.slice(NEAREST) : [];
  const open = more || extra.some((area) => area.id === selected);
  const hidden = new Set(open ? [] : extra.map((area) => area.id));
  // Cards rise in page order, across the groups.
  const order = new Map(GROUPS.flatMap((g) => areas.filter((a) => a.group === g.id)).map((a, index) => [a.id, index]));
  return (
    <section aria-labelledby="routes-title" className="section routes-section">
      <div className="routes-head">
        <h2 id="routes-title">Where are you headed?</h2>
        {towns.length > 1 && (
          <label className="origin">
            Starting from
            <select value={origin} onChange={(event) => onOrigin(event.target.value)}>
              {towns.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {/* Changing the starting town swaps the cards without moving focus: say what is there now. */}
      <p className="sr-only" role="status">
        {origin === HOME_TOWN
          ? ""
          : `${trips.length} ${trips.length === 1 ? "drive" : "drives"} from ${origin}${hidden.size ? `, the nearest ${trips.length - hidden.size} shown` : ""}.`}
      </p>
      {areas.filter((area) => area.strip).length === 0 && (
        <p className="routes-none">No routes are followed from {origin} right now. The county and regional reports below still apply.</p>
      )}
      {GROUPS.map((group) => {
        const mine = areas.filter((area) => area.group === group.id && !hidden.has(area.id));
        if (mine.length === 0) return null;
        return (
          <div key={group.id} className="routes-group">
            <h3 className="routes-group__title" id={`routes-${group.id}`}>
              {group.title}
            </h3>
            <ul className={`routes routes--${group.id}`} aria-labelledby={`routes-${group.id}`}>
              {mine.map((area) => {
                const index = order.get(area.id) ?? 0;
                const active = selected === area.id;
                const [toward, ...rest] = area.label.split(" to ");
                const reported = Math.round(CONDITION_ORDER.reduce((sum, c) => sum + area.miles[c], 0));
                const drive = Math.round(routeMiles(area));
                return (
                  <li key={area.id} style={{ animationDelay: `${index * 45}ms` }}>
                    <button
                      type="button"
                      className={`route${active ? " route--active" : ""}`}
                      aria-pressed={active}
                      onClick={() => onSelect(area.id)}
                      onPointerEnter={(e) => e.pointerType === "mouse" && onHover(area.id)}
                      onPointerLeave={() => onHover(null)}
                      onFocus={() => onHover(area.id)}
                      onBlur={() => onHover(null)}
                    >
                      <span className="route__top">
                        <span className="route__via">{area.via}</span>
                        <span
                          className="pill"
                          style={{ background: CONDITION_COLOR[area.worst], color: CONDITION_TEXT[area.worst] }}
                        >
                          {area.worst}
                        </span>
                      </span>
                      <span className="route__label">
                        {rest.length ? (
                          <>
                            <span className="route__toward">{toward} to</span> {rest.join(" to ")}
                          </>
                        ) : (
                          area.label
                        )}
                      </span>
                      {/* With nothing reported the line under it already says so. */}
                      {(area.strip || reported > 0) && (
                        <span className="route__meta">
                          {area.strip ? `${drive} mi · ${driveTime(drive)}` : `${reported.toLocaleString("en-US")} highway miles reported`}
                        </span>
                      )}
                      <RouteThumb area={area} segments={segments} />
                      <Report area={area} outlook={outlook} active={active && !tripOnMap} />
                      {pavement(segments, area.id)
                        .filter((item) => item.icy)
                        .slice(0, 1)
                        .map((item) => (
                          <span key={item.surface} className="route__pavement">
                            Pavement {item.surface} on {item.miles} mi
                          </span>
                        ))}
                      {changed.includes(area.id) && <span className="trend trend--changed">Just changed</span>}
                      {area.trend && (
                        <span className={`trend trend--${area.trend}`}>
                          {area.trend === "worse" ? "Worse than an hour ago" : "Better than an hour ago"}
                        </span>
                      )}
                    </button>
                    {active && (
                      <span className="route__actions">
                        <button type="button" className="route__go route__go--map" onClick={onShowMap}>
                          Show on map
                        </button>
                        <button type="button" className="route__go" onClick={onShowDetail}>
                          {area.strip ? "Route detail" : "Full detail"}
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {extra.length > 0 && (
        <button type="button" className="routes-more" aria-expanded={open} onClick={() => setMore(!open)} disabled={open && !more}>
          {open ? "Show fewer" : `Show ${extra.length} more, farther away`}
        </button>
      )}
    </section>
  );
}
