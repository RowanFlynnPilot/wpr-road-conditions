import { when } from "../conditions";
import type { Outages } from "../types";

/** Under this many customers out across the ten counties the page says nothing: a few are out on any day. */
export const OUTAGE_LEAST = 25;

const count = (n: number) => n.toLocaleString("en-US");

/**
 * Power outages in the ten counties, in a line: one utility's own estimate, said as that.
 * The outages themselves are pins on the map.
 */
export function OutageLine({ outages, now, onShow }: { outages: Outages; now: number; onShow: () => void }) {
  const counties = Object.entries(outages.counties).filter(([, customers]) => customers > 0);
  const named = counties.slice(0, 4);
  const rest = counties.slice(4).reduce((sum, [, customers]) => sum + customers, 0);
  return (
    <aside className="outage" aria-label="Power outages">
      <svg viewBox="0 0 12 12" width="18" height="18" aria-hidden="true">
        <path d="M7 0 2 7h3l-1 5 6-7.5H6.6z" fill="currentColor" />
      </svg>
      <p>
        <strong>
          Power is out for about {count(outages.customers)} {outages.utility} customers
        </strong>{" "}
        in the ten counties
        {named.length > 0 && (
          <>
            : {named.map(([county, customers]) => `${county} ${count(customers)}`).join(", ")}
            {rest > 0 && `, elsewhere ${count(rest)}`}
          </>
        )}
        .{" "}
        <span>
          The utility's own estimate as of {when(outages.fetched, now)}; other utilities serve parts of the area and are not counted.
        </span>
      </p>
      <button type="button" onClick={onShow}>
        Show on the map
      </button>
    </aside>
  );
}
