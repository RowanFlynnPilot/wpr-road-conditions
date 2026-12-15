import { CONDITION_COLOR, CONDITION_ORDER, CONDITION_TEXT, ago } from "../conditions";
import type { Area } from "../types";

interface Props {
  areas: Area[];
  selected: string;
  onSelect: (id: string) => void;
  now: number;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function detail(area: Area): string {
  const parts: string[] = [];
  if (area.worst !== "Normal" && area.worst !== "No Report") {
    parts.push(`${Math.round(area.miles[area.worst])} mi ${area.worst.toLowerCase()}`);
  }
  if (area.closureCount > 0) parts.push(plural(area.closureCount, "closure"));
  if (area.incidentCount > 0) parts.push(plural(area.incidentCount, "crash or incident"));
  if (area.scheduledClosureCount > 0) parts.push(plural(area.scheduledClosureCount, "scheduled closure"));
  if (area.alertCount > 0) parts.push("weather alert");
  return parts.length ? parts.join(" · ") : "No problems reported";
}

export function RouteCards({ areas, selected, onSelect, now }: Props) {
  return (
    <section aria-label="Marathon County and routes out of Wausau">
      <h2>Where are you headed?</h2>
      <ul className="routes">
        {areas.map((area) => {
          const total = CONDITION_ORDER.reduce((sum, c) => sum + area.miles[c], 0);
          const active = selected === area.id;
          return (
            <li key={area.id}>
              <button
                type="button"
                className={`route${active ? " route--active" : ""}`}
                aria-pressed={active}
                onClick={() => onSelect(area.id)}
              >
                <span className="route__via mono">{area.via}</span>
                <span className="route__label">{area.label}</span>
                <span
                  className="pill"
                  style={{ background: CONDITION_COLOR[area.worst], color: CONDITION_TEXT[area.worst] }}
                >
                  {area.worst}
                </span>
                <span className="bar" aria-hidden="true">
                  {CONDITION_ORDER.filter((c) => area.miles[c] > 0).map((c) => (
                    <span
                      key={c}
                      style={{ width: `${(area.miles[c] / total) * 100}%`, background: CONDITION_COLOR[c] }}
                    />
                  ))}
                </span>
                <span className="route__detail">{detail(area)}</span>
                <span className="route__reported mono">511 report {ago(area.updated, now)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
