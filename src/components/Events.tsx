import { ago, eventLabel, isUrgent } from "../conditions";
import type { RoadEvent } from "../types";
import { ConeIcon, WarningIcon } from "./icons";

function EventList({ events, now }: { events: RoadEvent[]; now: number }) {
  return (
    <ul className="events">
      {events.map((event) => {
        const urgent = isUrgent(event);
        return (
          <li key={event.id} className={urgent ? "event event--urgent" : "event"}>
            <span className="event__icon">{urgent ? <WarningIcon /> : <ConeIcon />}</span>
            <div>
              <p className="event__head">
                <strong>{eventLabel(event)}</strong>
                <span className="mono">{event.roadway}</span>
                {event.county && <span>{event.county} County</span>}
              </p>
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
  // Scheduled full closures first, then other roadwork.
  const routine = events
    .filter((e) => !isUrgent(e))
    .sort((a, b) => Number(b.fullClosure) - Number(a.fullClosure) || newest(a, b));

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
          </summary>
          <EventList events={routine} now={now} />
        </details>
      )}
    </section>
  );
}
