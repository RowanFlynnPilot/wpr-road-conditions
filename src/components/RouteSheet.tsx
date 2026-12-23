import { pavement, pavementWords } from "../pavement";
import { useState } from "react";
import { track } from "../analytics";
import { shareUrl } from "../host";
import {
  CONDITION_COLOR,
  CONDITION_ORDER,
  CONDITION_TEXT,
  REGION_ID,
  WX_LABEL,
  ago,
  roadLabel,
  snowShort,
  when,
} from "../conditions";
import type { Area, Camera, RoadEvent, Segment, TravelTime } from "../types";
import { WxIcon } from "./icons";
import { RouteStrip } from "./Strip";

interface Props {
  area: Area;
  segments: Segment[];
  events: RoadEvent[];
  cameras: Camera[];
  travelTimes: TravelTime[];
  now: number;
  daylight: boolean;
  onCamera: (id: number) => void;
}

// 511WI writes "I-39, STH 82 to Columbia Co. line (Driving)": the roadway is
// already in its own column and every segment is the driving lanes.
const place = (segment: Segment) =>
  segment.location
    .replace(/\s*\(Driving\)\s*$/i, "")
    .replace(new RegExp(`^${segment.roadway.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},?\\s*`, "i"), "");

function Breakdown({ area }: { area: Area }) {
  const shown = CONDITION_ORDER.filter((c) => area.miles[c] >= 0.05);
  return (
    <ul className="breakdown">
      {shown.map((c) => (
        <li key={c}>
          <span className="swatch" style={{ background: CONDITION_COLOR[c] }} />
          <strong>{Math.round(area.miles[c])} mi</strong> {c.toLowerCase()}
        </li>
      ))}
    </ul>
  );
}

/** For the county, which has no single line of travel: one chip per highway, worst report first. */
function Highways({ segments }: { segments: Segment[] }) {
  const worst = new Map<string, Segment["condition"]>();
  for (const segment of segments) {
    const seen = worst.get(segment.roadway);
    if (!seen || CONDITION_ORDER.indexOf(segment.condition) < CONDITION_ORDER.indexOf(seen)) {
      worst.set(segment.roadway, segment.condition);
    }
  }
  const rows = [...worst].sort(
    ([a, ca], [b, cb]) =>
      CONDITION_ORDER.indexOf(ca) - CONDITION_ORDER.indexOf(cb) || a.localeCompare(b, "en", { numeric: true }),
  );
  return (
    <ul className="highways" aria-label="Worst reported condition on each highway">
      {rows.map(([roadway, condition]) => (
        <li key={roadway} className={condition === "Normal" ? "highway" : "highway highway--flag"}>
          <span className="swatch" style={{ background: CONDITION_COLOR[condition] }} />
          <span className="highway__name">{roadLabel(roadway)}</span>
          <span className="highway__cond">{condition}</span>
        </li>
      ))}
    </ul>
  );
}

/** For the region: one chip per county, worst report first, with how many stretches are not normal. */
function Counties({ segments }: { segments: Segment[] }) {
  const byCounty = new Map<string, Segment[]>();
  for (const segment of segments) byCounty.set(segment.county, [...(byCounty.get(segment.county) ?? []), segment]);
  const rows = [...byCounty].map(([county, mine]) => {
    const worst = mine.reduce<Segment["condition"]>(
      (seen, s) => (CONDITION_ORDER.indexOf(s.condition) < CONDITION_ORDER.indexOf(seen) ? s.condition : seen),
      "No Report",
    );
    const flagged = mine.filter((s) => s.condition !== "Normal" && s.condition !== "No Report").length;
    return { county, worst, flagged, total: mine.length };
  });
  rows.sort(
    (a, b) => CONDITION_ORDER.indexOf(a.worst) - CONDITION_ORDER.indexOf(b.worst) || a.county.localeCompare(b.county),
  );
  return (
    <ul className="highways" aria-label="Worst reported condition in each county">
      {rows.map((row) => (
        <li key={row.county} className={row.flagged ? "highway highway--flag" : "highway"}>
          <span className="swatch" style={{ background: CONDITION_COLOR[row.worst] }} />
          <span className="highway__name">{row.county}</span>
          <span className="highway__cond">
            {row.flagged ? `${row.worst} · ${row.flagged} of ${row.total} stretches` : row.worst}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 511's timed links around the Wausau interchange: minutes now, and how far over the usual. */
function DriveTimes({ times, now }: { times: TravelTime[]; now: number }) {
  if (times.length === 0) return null;
  const newest = Math.max(...times.map((t) => t.updated));
  return (
    <div className="drive">
      <p className="towns__title">
        Drive times through Wausau <span className="drive__age mono">511 reading {ago(newest, now)}</span>
      </p>
      <ul className="drive__list">
        {times.map((time) => (
          <li key={time.id} className={time.delay >= 3 ? "drive__row drive__row--slow" : "drive__row"}>
            <span className="drive__name">{time.name}</span>
            <span className="drive__min">
              <strong>{time.minutes} min</strong>
              <span>{time.delay >= 1 ? `${time.delay} min slower than usual` : `usual for ${time.miles} mi`}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Towns({ area, now, daylight }: { area: Area; now: number; daylight: boolean }) {
  const stops = area.strip?.stops.filter((s) => s.forecast) ?? [];
  if (stops.length === 0) return null;
  return (
    <div className="towns">
      <p className="towns__title">Forecast along the way, next 24 hours</p>
      <ol className="towns__list">
        {stops.map((stop) => {
          const f = stop.forecast!;
          const snowing = f.snow >= 0.1 || f.ice > 0;
          return (
            <li key={stop.name} className={snowing ? "town town--snow" : "town"}>
              <p className="town__name">{stop.name}</p>
              <p className="town__now">
                <WxIcon wx={f.wx} day={daylight} size={18} />
                <span className="town__temp">{f.temp}°</span>
                <span className="town__wx">{WX_LABEL[f.wx]}</span>
              </p>
              <p className="town__snow">
                <strong>{f.ice > 0 ? "Ice" : snowShort(f.snow)}</strong>
                {f.ice > 0 ? " possible" : " snow"}
                {snowing && f.snowStart !== null && f.snowStart * 1000 > now && (
                  <span> from {when(f.snowStart, now)}</span>
                )}
              </p>
              <p className="town__more">
                Low {f.low}°{f.gust !== null && f.gust >= 25 && ` · gusts ${f.gust} mph`}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Stretches({ area, segments, now }: { area: Area; segments: Segment[]; now: number }) {
  const order = new Map(area.strip?.spans.map((span) => [span.id, span.from]));
  const byCounty = area.id === REGION_ID;
  const rows = [...segments].sort((a, b) =>
    order.size
      ? (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
      : (byCounty ? a.county.localeCompare(b.county) : 0) || a.roadway.localeCompare(b.roadway, "en", { numeric: true }) || a.location.localeCompare(b.location),
  );
  const troubled = rows.some((s) => s.condition !== "Normal");
  const none = rows.length === 0; // off season: no drawer for an empty table
  // Up to 190 rows for the region: not built until the reader opens the drawer.
  const [open, setOpen] = useState(troubled && rows.length <= 12);
  if (none) return null;
  return (
    <details className="stretches" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        Every reported stretch <span className="count">{rows.length}</span>
      </summary>
      {open && (
      <div className="stretches__scroll">
        <table>
          <thead>
            <tr>
              {byCounty && <th scope="col">County</th>}
              <th scope="col">Highway</th>
              <th scope="col">Stretch</th>
              <th scope="col">Condition</th>
              <th scope="col">Surface</th>
              <th scope="col">Reported</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((segment) => (
              <tr key={segment.id}>
                {byCounty && <td>{segment.county}</td>}
                <td className="mono">{roadLabel(segment.roadway)}</td>
                <td>{place(segment)}</td>
                <td>
                  <span className="cond">
                    <span className="swatch" style={{ background: CONDITION_COLOR[segment.condition] }} />
                    {segment.condition}
                  </span>
                </td>
                <td>{segment.surface}</td>
                <td className="mono">{ago(segment.updated, now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </details>
  );
}

/** Hands out a link that opens on this route: the phone's share sheet where there is one, else the clipboard. */
function ShareButton({ area }: { area: Area }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = shareUrl(area.id);
    track("route_share", { area: area.id });
    try {
      if (navigator.share) {
        await navigator.share({ title: `Road conditions: ${area.label}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (error) {
      if ((error as Error).name === "AbortError") return; // closed the share sheet
      // The clipboard is blocked (some embeds): show the link to copy by hand.
      window.prompt("Copy this link", url);
    }
  };
  return (
    <button type="button" className="share" onClick={share}>
      {copied ? "Link copied" : area.strip ? "Share this route" : "Share this view"}
    </button>
  );
}

/** Everything about the selected area, between the cards and the map. */
/** 511's pavement reading on the stretches it still calls normal: damp, wet, wet near freezing. */
function PavementNote({ segments, areaId }: { segments: Segment[]; areaId: string }) {
  const items = pavement(segments, areaId);
  if (items.length === 0) return null;
  return (
    <p className={items.some((item) => item.icy) ? "pavement pavement--icy" : "pavement"}>
      <span>Pavement where the road reads normal: {items.map(pavementWords).join(" · ").toLowerCase()}</span>
      <small>511 Wisconsin's pavement reading, from its weather and pavement models</small>
    </p>
  );
}

export function RouteSheet({ area, segments, events, cameras, travelTimes, now, daylight, onCamera }: Props) {
  return (
    <section className="sheet" aria-labelledby="sheet-title" aria-live="polite">
      <header className="sheet__head">
        <div>
          <p className="sheet__via">{area.via}</p>
          <h2 id="sheet-title">{area.label}</h2>
        </div>
        <p className="sheet__status">
          <span className="pill pill--lg" style={{ background: CONDITION_COLOR[area.worst], color: CONDITION_TEXT[area.worst] }}>
            {area.worst}
          </span>
          <span className="sheet__reported mono">
            {area.updated === null ? "No winter road report from 511" : `511 report ${ago(area.updated, now)}`}
          </span>
          {area.trend && (
            <span className={`trend trend--${area.trend}`}>
              {area.trend === "worse" ? "Worse than an hour ago" : "Better than an hour ago"}
            </span>
          )}
          <ShareButton area={area} />
        </p>
      </header>
      {area.strip && <RouteStrip strip={area.strip} events={events} cameras={cameras} now={now} onCamera={onCamera} />}
      <Breakdown area={area} />
      <PavementNote segments={segments} areaId={area.id} />
      {!area.strip && (area.id === REGION_ID ? <Counties segments={segments} /> : <Highways segments={segments} />)}
      {area.id === "county" && <DriveTimes times={travelTimes} now={now} />}
      <Towns area={area} now={now} daylight={daylight} />
      <Stretches area={area} segments={segments} now={now} />
    </section>
  );
}
