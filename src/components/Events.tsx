import { ago, eventLabel, inEffect, isUrgent, windowText } from "../conditions";
import type { RoadEvent } from "../types";
import { ConeIcon, WarningIcon } from "./icons";

function EventList({ events, now }: { events: RoadEvent[]; now: number }) {
  return (
    <ul className="events">
      {events.map((event) => {
        const urgent = isUrgent(event);
        const hours = windowText(event, now);
        return (
          <li key={event.id} className={urgent ? "event event--urgent" : "event"}>
            <span className="event__icon">{urgent ? <WarningIcon /> : <ConeIcon />}</span>
            <div>
              <p className="event__head">
                <strong>{eventLabel(event, now)}</strong>
                <span className="mono">{event.roadway}</span>
                {event.county && <span>{event.county} County</span>}
              </p>
              {hours && (
                <p className={inEffect(event, now) ? "event__hours event__hours--on" : "event__hours"}>{hours}</p>
              )}
              <p className="event__text">{event.description}</p>
              <p className="mono event__time">Updated {ago(event.updated, now)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Events({ events, now }: { events: RoadEvent[]; now: number }) {
  const newest = (a: RoadEvent, b: RoadEvent) => b.updated - a.updated;
  const urgent = events.filter(isUrgent).sort(newest);
  // What is in effect right now first, then scheduled full closures, then other roadwork.
  const routine = events
    .filter((e) => !isUrgent(e))
    .sort(
      (a, b) =>
        Number(inEffect(b, now)) - Number(inEffect(a, now)) ||
        Number(b.fullClosure) - Number(a.fullClosure) ||
        newest(a, b),
    );
  const active = routine.filter((e) => inEffect(e, now)).length;

  return (
    <section aria-labelledby="events-title" className="section">
      <h2 id="events-title">Crashes and closures</h2>
      {urgent.length === 0 ? (
        <p className="empty">
          <span className="empty__dot" aria-hidden="true" />
          No crashes or unplanned closures reported here.
        </p>
      ) : (
        <EventList events={urgent} now={now} />
      )}
      {routine.length > 0 && (
        <details className="fold">
          <summary>
            Roadwork and scheduled closures <span className="count">{routine.length}</span>
            {active > 0 && <span className="fold__note">{active} in effect now</span>}
          </summary>
          <EventList events={routine} now={now} />
        </details>
      )}
    </section>
  );
}
