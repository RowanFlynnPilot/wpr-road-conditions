import { ago, eventLabel, isUrgent } from "../conditions";
import type { RoadEvent } from "../types";

function EventList({ events, now }: { events: RoadEvent[]; now: number }) {
  return (
    <ul className="events">
      {events.map((event) => (
        <li key={event.id} className={isUrgent(event) ? "event event--closed" : "event"}>
          <p className="event__head">
            <strong>{eventLabel(event)}</strong> · {event.roadway}
            {event.county && `, ${event.county} County`}
          </p>
          <p>{event.description}</p>
          <p className="mono event__time">Updated {ago(event.updated, now)}</p>
        </li>
      ))}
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
    <section aria-label="Crashes, closures and roadwork">
      <h2>Crashes and closures</h2>
      {urgent.length === 0 ? (
        <p className="empty">No crashes or unplanned closures reported.</p>
      ) : (
        <EventList events={urgent} now={now} />
      )}
      {routine.length > 0 && (
        <details className="roadwork">
          <summary>Roadwork and scheduled closures ({routine.length})</summary>
          <EventList events={routine} now={now} />
        </details>
      )}
    </section>
  );
}
