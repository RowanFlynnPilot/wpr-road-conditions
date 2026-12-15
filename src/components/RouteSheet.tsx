import {
  CONDITION_COLOR,
  CONDITION_ORDER,
  CONDITION_TEXT,
  WX_LABEL,
  ago,
  roadLabel,
  snowShort,
  when,
} from "../conditions";
import type { Area, Camera, RoadEvent, Segment } from "../types";
import { WxIcon } from "./icons";
import { RouteStrip } from "./Strip";

interface Props {
  area: Area;
  segments: Segment[];
  events: RoadEvent[];
  cameras: Camera[];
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
  const rows = [...segments].sort((a, b) =>
    order.size
      ? (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
      : a.roadway.localeCompare(b.roadway, "en", { numeric: true }) || a.location.localeCompare(b.location),
  );
  const troubled = rows.some((s) => s.condition !== "Normal");
  return (
    <details className="stretches" open={troubled && rows.length <= 12}>
      <summary>
        Every reported stretch <span className="count">{rows.length}</span>
      </summary>
      <div className="stretches__scroll">
        <table>
          <thead>
            <tr>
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
    </details>
  );
}

/** Everything about the selected area, between the cards and the map. */
export function RouteSheet({ area, segments, events, cameras, now, daylight, onCamera }: Props) {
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
          <span className="sheet__reported mono">511 report {ago(area.updated, now)}</span>
        </p>
      </header>
      {area.strip && <RouteStrip strip={area.strip} events={events} cameras={cameras} onCamera={onCamera} />}
      <Breakdown area={area} />
      {!area.strip && <Highways segments={segments} />}
      <Towns area={area} now={now} daylight={daylight} />
      <Stretches area={area} segments={segments} now={now} />
    </section>
  );
}
