import { track } from "../analytics";
import { CONDITION_COLOR, CONDITION_ORDER, REGION_ID, clock, verdict } from "../conditions";
import { ACTIVE_SPONSOR } from "../sponsor";
import type { Condition, Conditions } from "../types";

const WPR = /(^|\.)wausaupilotandreview\.com$/;
const STALE_SECONDS = 30 * 60;
const SHORT: Partial<Record<Condition, string>> = {
  "Travel Not Advised": "travel not advised",
  "Completely Covered": "snow covered",
  "Partially Covered": "slippery in places",
};

/** Where a click goes: the article named in ?to= when it is on WPR's own site, else this page in full. */
export function destination(): string {
  try {
    const url = new URL(new URLSearchParams(window.location.search).get("to") ?? "");
    if (url.protocol === "https:" && WPR.test(url.hostname)) return url.href;
  } catch {
    /* no address, or not one: fall through */
  }
  return `${window.location.origin}${window.location.pathname}`;
}

/**
 * The whole report as one line, for the front page and article sidebars: add ?strip to the
 * address. The whole strip is a link to the full tool. Null data means the report could not load.
 */
export function StatusStrip({ data, now }: { data: Conditions | null; now: number }) {
  const href = destination();
  const open = { href, target: "_top", rel: "noopener", onClick: () => track("strip_click") };
  if (!data) {
    return (
      <a className="ticker" {...open}>
        <span className="ticker__body">
          <span className="ticker__kicker">Road conditions</span>
          <strong>Live road conditions, cameras and forecast for central Wisconsin</strong>
        </span>
        <span className="ticker__go">Open</span>
      </a>
    );
  }
  const v = verdict(data.areas, data.events, data.outlook, now);
  const areas = data.areas.filter((area) => area.id !== REGION_ID);
  const worst = CONDITION_ORDER.find((c) => c !== "No Report" && areas.some((area) => area.worst === c)) ?? "No Report";
  const counts = CONDITION_ORDER.flatMap((c) => {
    const n = areas.filter((area) => area.worst === c).length;
    return SHORT[c] && n > 0 ? [`${n} ${n === 1 ? "route" : "routes"} ${SHORT[c]}`] : [];
  });
  const stale = now / 1000 - data.generatedAt > STALE_SECONDS;
  return (
    <a className="ticker" style={{ borderTopColor: CONDITION_COLOR[worst] }} {...open}>
      <span className="ticker__dot" style={{ background: CONDITION_COLOR[worst] }} aria-hidden="true" />
      <span className="ticker__body">
        <span className="ticker__kicker">
          Road conditions · {stale && "as of "}
          {clock(data.generatedAt)}
          {ACTIVE_SPONSOR && <span className="ticker__by"> · Presented by {ACTIVE_SPONSOR.name}</span>}
        </span>
        <strong>{v.headline}</strong>
        {counts.length > 0 && <span className="ticker__counts">{counts.join(" · ")}</span>}
      </span>
      {ACTIVE_SPONSOR && (
        <span className="ticker__sponsor">
          <span>Presented by</span>
          {ACTIVE_SPONSOR.logoUrl ? <img src={ACTIVE_SPONSOR.logoUrl} alt={ACTIVE_SPONSOR.name} /> : <b>{ACTIVE_SPONSOR.name}</b>}
        </span>
      )}
      <span className="ticker__go">
        Live map <span>and cameras</span>
      </span>
    </a>
  );
}
