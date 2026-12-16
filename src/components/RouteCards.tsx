import { CONDITION_COLOR, CONDITION_ORDER, CONDITION_TEXT, REGION_ID, snowAhead, snowShort } from "../conditions";
import type { Area, Hour } from "../types";
import { SnowflakeIcon } from "./icons";
import { MiniStrip } from "./Strip";

interface Props {
  areas: Area[];
  selected: string;
  onSelect: (id: string) => void;
  /** Wausau's hourly forecast, for the county card. */
  outlook: Hour[] | null;
}

const plural = (count: number, noun: string, many = `${noun}s`) => `${count} ${count === 1 ? noun : many}`;

function detail(area: Area): string {
  const parts: string[] = [];
  if (area.worst !== "Normal" && area.worst !== "No Report") {
    parts.push(`${Math.round(area.miles[area.worst])} mi ${area.worst.toLowerCase()}`);
  }
  if (area.closureCount > 0) parts.push(plural(area.closureCount, "closure"));
  if (area.incidentCount > 0) parts.push(plural(area.incidentCount, "crash", "crashes"));
  if (area.closedNowCount > 0) parts.push(`${area.closedNowCount} closed now (scheduled)`);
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

function Snow({ area, outlook }: { area: Area; outlook: Hour[] | null }) {
  // Ten counties do not share one forecast.
  if (area.id === REGION_ID) return <span className="route__snow">Every state and U.S. highway</span>;
  const ahead =
    snowAhead(area) ??
    (outlook ? { inches: outlook.slice(0, 24).reduce((sum, h) => sum + h.snow, 0), town: "Wausau" } : null);
  if (!ahead) return null;
  if (ahead.inches < 0.1) return <span className="route__snow">No snow forecast, next 24 hrs</span>;
  return (
    <span className="route__snow route__snow--some">
      <SnowflakeIcon size={14} />
      {area.strip ? `Up to ${snowShort(ahead.inches)} of snow ahead · ${ahead.town}` : `${snowShort(ahead.inches)} of snow in the next 24 hrs`}
    </span>
  );
}

const GROUPS: { id: Area["group"]; title: string }[] = [
  { id: "area", title: "The whole area" },
  { id: "near", title: "Nearby towns" },
  { id: "far", title: "Longer trips" },
];

export function RouteCards({ areas, selected, onSelect, outlook }: Props) {
  // Cards rise in page order, across the groups.
  const order = new Map(GROUPS.flatMap((g) => areas.filter((a) => a.group === g.id)).map((a, index) => [a.id, index]));
  return (
    <section aria-labelledby="routes-title" className="section routes-section">
      <h2 id="routes-title">Where are you headed?</h2>
      {GROUPS.map((group) => {
        const mine = areas.filter((area) => area.group === group.id);
        if (mine.length === 0) return null;
        return (
          <div key={group.id} className="routes-group">
            <h3 className="routes-group__title" id={`routes-${group.id}`}>
              {group.title}
            </h3>
            <ul className={`routes routes--${group.id}`} aria-labelledby={`routes-${group.id}`}>
              {mine.map((area) => {
                const index = order.get(area.id) ?? 0;
            const active = selected === area.id;
            const [toward, ...rest] = area.label.split(" to ");
            return (
              <li key={area.id} style={{ animationDelay: `${index * 45}ms` }}>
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
                  <Snow area={area} outlook={outlook} />
                </button>
              </li>
            );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
