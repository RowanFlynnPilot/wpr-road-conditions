import { CONDITION_COLOR, CONDITION_ORDER, eventLabel, isUrgent } from "../conditions";
import type { Camera, RoadEvent, Strip as StripData } from "../types";

const pct = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

/** Condition spans only: the route at a glance, for a card. */
export function MiniStrip({ strip }: { strip: StripData }) {
  // Worst drawn last so an overlap never hides the more serious report.
  const spans = [...strip.spans].sort(
    (a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition),
  );
  return (
    <span className="strip strip--mini" aria-hidden="true">
      <span className="strip__track">
        {spans.map((span) => (
          <span
            key={`${span.id}@${span.from}`}
            className="strip__span"
            style={{
              left: pct(span.from),
              width: pct(Math.max(span.to - span.from, 0.004)),
              background: CONDITION_COLOR[span.condition],
            }}
          />
        ))}
      </span>
      {strip.stops.map((stop) => (
        <span key={stop.name} className="strip__dot" style={{ left: pct(stop.at) }} />
      ))}
      {/* The card's title names both ends; the dots between them are these towns. */}
      {strip.stops.length > 2 && (
        <span className="strip__mids">
          {strip.stops.slice(1, -1).map((stop) => (
            <span key={stop.name} style={{ left: pct(stop.at) }}>
              {stop.name}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

interface Props {
  strip: StripData;
  events: RoadEvent[];
  cameras: Camera[];
  now: number;
  onCamera: (id: number) => void;
}

/** The whole route as a line: conditions, towns, trouble spots and cameras in travel order. */
export function RouteStrip({ strip, events, cameras, now, onCamera }: Props) {
  const spans = [...strip.spans].sort(
    (a, b) => CONDITION_ORDER.indexOf(b.condition) - CONDITION_ORDER.indexOf(a.condition),
  );
  const eventById = new Map(events.map((e) => [e.id, e]));
  const cameraById = new Map(cameras.map((c) => [c.id, c]));
  const last = strip.stops.length - 1;
  const crowded = crowdedNames(strip.stops);
  return (
    <div className="strip strip--full">
      <div className="strip__marks">
        {strip.marks.map((mark) => {
          if (mark.kind === "event") {
            const event = eventById.get(mark.id);
            if (!event || !isUrgent(event)) return null;
            return (
              <span
                key={`e${mark.id}`}
                className="strip__event"
                style={{ left: pct(mark.at) }}
                title={`${eventLabel(event, now)}: ${event.description}`}
              >
                <span className="sr-only">
                  {eventLabel(event, now)}: {event.description}
                </span>
              </span>
            );
          }
          const camera = cameraById.get(mark.id);
          if (!camera) return null;
          return (
            <button
              key={`c${mark.id}`}
              type="button"
              className="strip__camera"
              style={{ left: pct(mark.at) }}
              title={`Camera: ${camera.location}`}
              aria-label={`Open camera at ${camera.location}`}
              onClick={() => onCamera(camera.id)}
            />
          );
        })}
      </div>
      <div className="strip__track" role="img" aria-label="Road conditions along the route, in travel order">
        {spans.map((span) => (
          <span
            key={`${span.id}@${span.from}`}
            className="strip__span"
            style={{
              left: pct(span.from),
              width: pct(Math.max(span.to - span.from, 0.004)),
              background: CONDITION_COLOR[span.condition],
            }}
          />
        ))}
        {strip.stops.map((stop) => (
          <span key={stop.name} className="strip__dot" style={{ left: pct(stop.at) }} />
        ))}
      </div>
      <div className="strip__names" aria-hidden="true">
        {strip.stops.map((stop, index) =>
          crowded.has(stop.name) ? null : (
          <span
            key={stop.name}
            className={`strip__name${index === 0 ? " strip__name--first" : index === last ? " strip__name--last" : ""}`}
            style={index === 0 || index === last ? undefined : { left: pct(stop.at) }}
          >
            {stop.name}
          </span>
          ),
        )}
      </div>
    </div>
  );
}

/** A town's name needs about this much of the line to itself; the forecast row below lists every town anyway. */
const NAME_ROOM = 0.14;

/** Middle towns whose names would sit on a neighbour's: too close to the last name shown, or to the end. */
export function crowdedNames(stops: { name: string; at: number }[]): Set<string> {
  const hidden = new Set<string>();
  let shownAt = 0;
  stops.slice(1, -1).forEach((stop) => {
    if (stop.at - shownAt < NAME_ROOM || 1 - stop.at < NAME_ROOM) hidden.add(stop.name);
    else shownAt = stop.at;
  });
  return hidden;
}
