import { useState, type PointerEvent } from "react";
import { track } from "../analytics";
import { useSeen } from "../motion";
import { CONDITION_COLOR, ago, clock, whenPast } from "../conditions";
import type { Recap } from "../recap";
import type { Condition } from "../types";
import { ChartTip, TipRow, useTip } from "./ChartTip";

const STACK: Condition[] = ["Travel Not Advised", "Completely Covered", "Partially Covered"];
const HEIGHT = 64;
const miles = (n: number) => Math.round(n).toLocaleString("en-US");

/** The last day on the region's highways: how bad it got, when, and what it left. */
export function StormRecap({ recap, storm, now }: { recap: Recap; storm: boolean; now: number }) {
  // On a phone the sentence is the recap; the chart and figures open on request.
  const [open, setOpen] = useState(() => !window.matchMedia("(max-width: 699px)").matches);
  const [figure, seen] = useSeen<HTMLElement>();
  const { runs, peak, total } = recap;
  const first = runs[0]!.t;
  const span = runs.at(-1)!.t - first;
  const top = Math.max(peak.bad, 1);
  const share = Math.round((peak.bad / total) * 100);
  const lead =
    recap.phase === "peak"
      ? `Roads are at their worst of the last ${Math.round(span / 3600)} hours right now: ${miles(recap.now.bad)} of ${miles(total)} highway miles are snow covered or slippery.`
      : `Roads were at their worst about ${whenPast(peak.t, now)}, with ${miles(peak.bad)} of ${miles(total)} highway miles snow covered or slippery. ` +
        (recap.phase === "easing" ? `That is down to ${miles(recap.now.bad)} now.` : `It is ${miles(recap.now.bad)} now.`);
  const hits = recap.crashes + recap.closures;
  // Where the worst run sits across the chart, 0 to 1; the label slides with it so it never leaves the card.
  const at = (peak.t - first) / span;
  const { tip, show, hide } = useTip<number>();
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const t = first + ((event.clientX - box.left) / box.width) * span;
    // The run whose bar is under the pointer: the last one that began before it.
    const i = Math.max(0, runs.filter((run) => run.t <= t).length - 1);
    const from = ((runs[i]!.t - first) / span) * box.width;
    const to = i + 1 < runs.length ? ((runs[i + 1]!.t - first) / span) * box.width : box.width;
    if (tip?.data !== i) show({ left: box.left + from, width: Math.max(to - from, 1), top: box.top, bottom: box.bottom }, i);
  };
  const shown = tip ? runs[tip.data] : undefined;
  return (
    <section className="section recap" aria-labelledby="recap-title">
      <div className="section__head">
        <h2 id="recap-title">{storm ? "The storm so far" : "The last day on the roads"}</h2>
        <p className="section__note">Central Wisconsin · as 511 reported it</p>
      </div>
      <p className="recap__lead">{lead}</p>
      {!open && (
        <button
          type="button"
          className="snowgrid__more"
          aria-expanded="false"
          onClick={() => {
            track("recap_open");
            setOpen(true);
          }}
        >
          Show the day's chart and figures
        </button>
      )}
      {open && (
        <>
      <figure className={seen ? "recap__chart is-seen" : "recap__chart"} ref={figure}>
        <svg data-tips onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === "mouse" && hide()} viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`Highway miles off normal over the last ${Math.round(span / 3600)} hours. ${lead}`}>
          {runs.map((run, i) => {
            const x = ((run.t - first) / span) * 1000;
            const width = i + 1 < runs.length ? ((runs[i + 1]!.t - first) / span) * 1000 - x : 0;
            let y = HEIGHT;
            return STACK.map((condition) => {
              const h = (run.miles[condition] / top) * (HEIGHT - 4);
              y -= h;
              return h > 0 && width > 0 ? <rect key={`${run.t}${condition}`} x={x} y={y} width={Math.max(width - 1.5, 1)} height={h} fill={CONDITION_COLOR[condition]} /> : null;
            });
          })}
        </svg>
        {tip && shown && (
          <ChartTip spot={tip.spot} kicker={whenPast(shown.t, now)} title={shown.bad < 0.5 ? "All normal" : `${miles(shown.bad)} mi off normal`}>
            {STACK.filter((c) => shown.miles[c] >= 0.5).map((c) => (
              <TipRow key={c} color={CONDITION_COLOR[c]} label={c} value={`${miles(shown.miles[c])} mi`} />
            ))}
            <span className="snowtip__note">{Math.round((shown.bad / total) * 100)}% of {miles(total)} reported miles</span>
          </ChartTip>
        )}
        <span className="recap__peak" style={{ left: `calc(14px + (100% - 28px) * ${at})`, transform: `translateX(-${at * 100}%)` }} aria-hidden="true">
          Worst
        </span>
        <figcaption aria-hidden="true">
          <span>{whenPast(first, now)}</span>
          <span>
            {STACK.slice()
              .reverse()
              .map((c) => (
                <span key={c}>
                  <i className="key" style={{ background: CONDITION_COLOR[c] }} /> {c}
                </span>
              ))}
          </span>
          <span>Now</span>
        </figcaption>
      </figure>
      <dl className="stats recap__stats">
        <div className="stat stat--hot">
          <dt>Worst so far</dt>
          <dd>{peak.t === runs.at(-1)!.t ? "Right now" : clock(peak.t)}</dd>
          {whenPast(peak.t, now) !== clock(peak.t) && <dd className="stat__note stat__note--day">{whenPast(peak.t, now).replace(`${clock(peak.t)} `, "")}</dd>}
          <dd className="stat__note">
            {share}% of reported miles off normal{peak.covered >= 1 ? `, ${miles(peak.covered)} mi snow covered or worse` : ""}
          </dd>
        </div>
        <div className="stat">
          <dt>Off normal now</dt>
          <dd>{miles(recap.now.bad)} mi</dd>
          <dd className="stat__note">{recap.phase === "peak" ? "The most of the day" : recap.phase === "easing" ? "Easing since the worst of it" : "Near the day's worst"}</dd>
        </div>
        {recap.countedSince !== null && (
          <div className="stat">
            <dt>Crashes and closures</dt>
            <dd>{hits}</dd>
            <dd className="stat__note">
              {hits === 0 ? "None reported" : `${recap.crashes} ${recap.crashes === 1 ? "crash" : "crashes"}, ${recap.closures} ${recap.closures === 1 ? "closure" : "closures"}`} since{" "}
              {whenPast(recap.countedSince, now)}
            </dd>
          </div>
        )}
        {recap.deepest.length > 0 && (
          <div className="stat">
            <dt>Most snow measured</dt>
            <dd>{recap.deepest[0]!.inches}″</dd>
            <dd className="stat__note">
              {recap.deepest[0]!.place || "In the region"}, {ago(recap.deepest[0]!.at, now)}
              {recap.deepest.length > 1 && `. Also ${recap.deepest.slice(1).map((r) => `${r.inches}″ ${r.place}`).join(", ")}`}
            </dd>
          </div>
        )}
      </dl>
        </>
      )}
    </section>
  );
}
