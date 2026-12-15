import { clock, weekday } from "../conditions";
import type { Alert } from "../types";
import { WarningIcon } from "./icons";

const until = (iso: string) => {
  const unix = Date.parse(iso) / 1000;
  return `${clock(unix)} ${weekday(unix)}`;
};

export function Alerts({ alerts }: { alerts: Alert[] }) {
  if (alerts.length === 0) return null;
  return (
    <section aria-label="Winter weather alerts" className="alerts">
      {alerts.map((alert) => (
        <article key={alert.id} className={alert.event.endsWith("Warning") ? "alert alert--warning" : "alert"}>
          <span className="alert__icon">
            <WarningIcon size={22} />
          </span>
          <div>
            <h2>{alert.event}</h2>
            <p className="alert__meta">
              {alert.counties.join(", ")} {alert.counties.length > 1 ? "counties" : "County"} · until{" "}
              {until(alert.ends)}
            </p>
            {alert.instruction && (
              <details>
                <summary>What the Weather Service advises</summary>
                <p>{alert.instruction}</p>
              </details>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
