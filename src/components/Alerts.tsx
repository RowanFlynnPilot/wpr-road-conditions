import type { Alert } from "../types";

const TIME = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Chicago",
});

export function Alerts({ alerts }: { alerts: Alert[] }) {
  if (alerts.length === 0) return null;
  return (
    <section aria-label="Winter weather alerts" className="alerts">
      {alerts.map((alert) => (
        <article key={alert.id} className="alert">
          <h2>{alert.event}</h2>
          <p className="alert__meta">
            {alert.counties.join(", ")} {alert.counties.length > 1 ? "counties" : "County"} · until{" "}
            <span className="mono">{TIME.format(new Date(alert.ends))}</span>
          </p>
          {alert.instruction && <p>{alert.instruction}</p>}
        </article>
      ))}
    </section>
  );
}
