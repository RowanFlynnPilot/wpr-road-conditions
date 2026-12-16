import { clock, weekday } from "../conditions";
import type { Alert, Notice } from "../types";
import { WarningIcon } from "./icons";

const until = (iso: string) => {
  const unix = Date.parse(iso) / 1000;
  return `${clock(unix)} ${weekday(unix)}`;
};

interface Props {
  alerts: Alert[];
  /** False when the Weather Service feed was down for this update. */
  available: boolean;
  notices: Notice[];
}

export function Alerts({ alerts, available, notices }: Props) {
  if (alerts.length === 0 && available && notices.length === 0) return null;
  return (
    <section aria-label="Alerts" className="alerts">
      {!available && (
        <p className="alerts__down">
          Weather alerts are unavailable right now. Road conditions below are current. Check{" "}
          <a href="https://www.weather.gov/grb/">weather.gov</a> for warnings.
        </p>
      )}
      {notices.map((notice) => (
        <article key={notice.message} className={notice.important ? "alert alert--warning" : "alert"}>
          <span className="alert__icon">
            <WarningIcon size={22} />
          </span>
          <div>
            <p className="alert__source">From 511 Wisconsin</p>
            <p className="alert__notice">{notice.message}</p>
          </div>
        </article>
      ))}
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
