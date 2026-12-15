import { CONDITION_COLOR, CONDITION_ORDER, CONDITION_TEXT } from "../conditions";
import type { Area } from "../types";
import { MiniStrip } from "./Strip";

interface Props {
  areas: Area[];
  selected: string;
  onSelect: (id: string) => void;
}

const plural = (count: number, noun: string, many = `${noun}s`) => `${count} ${count === 1 ? noun : many}`;

function detail(area: Area): string {
  const parts: string[] = [];
  if (area.worst !== "Normal" && area.worst !== "No Report") {
    parts.push(`${Math.round(area.miles[area.worst])} mi ${area.worst.toLowerCase()}`);
  }
  if (area.closureCount > 0) parts.push(plural(area.closureCount, "closure"));
  if (area.incidentCount > 0) parts.push(plural(area.incidentCount, "crash", "crashes"));
  if (area.scheduledClosureCount > 0) parts.push(`${area.scheduledClosureCount} scheduled`);
  if (area.alertCount > 0) parts.push("weather alert");
  return parts.length ? parts.join(" · ") : "No problems reported";
}

/** Proportional bar for the county, which has no single line of travel. */
function MilesBar({ area }: { area: Area }) {
  const total = CONDITION_ORDER.reduce((sum, c) => sum + area.miles[c], 0);
  return (
    <span className="strip strip--mini" aria-hidden="true">
      <span className="strip__track strip__track--flex">
        {CONDITION_ORDER.filter((c) => area.miles[c] > 0).map((c) => (
          <span key={c} style={{ width: `${(area.miles[c] / total) * 100}%`, background: CONDITION_COLOR[c] }} />
        ))}
      </span>
    </span>
  );
}

export function RouteCards({ areas, selected, onSelect }: Props) {
  return (
    <section aria-labelledby="routes-title" className="section">
      <h2 id="routes-title">Where are you headed?</h2>
      <ul className="routes">
        {areas.map((area) => {
          const active = selected === area.id;
          const [toward, ...rest] = area.label.split(" to ");
          return (
            <li key={area.id}>
              <button
                type="button"
                className={`route${active ? " route--active" : ""}`}
                aria-pressed={active}
                onClick={() => onSelect(area.id)}
              >
                <span className="route__top">
                  <span className="route__via">{area.via}</span>
                  <span
                    className="pill"
                    style={{ background: CONDITION_COLOR[area.worst], color: CONDITION_TEXT[area.worst] }}
                  >
                    {area.worst}
                  </span>
                </span>
                <span className="route__label">
                  {rest.length ? (
                    <>
                      <span className="route__toward">{toward} to</span> {rest.join(" to ")}
                    </>
                  ) : (
                    area.label
                  )}
                </span>
                {area.strip ? <MiniStrip strip={area.strip} /> : <MilesBar area={area} />}
                <span className="route__detail">{detail(area)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
