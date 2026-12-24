import { useEffect, useMemo, type PointerEvent } from "react";
import { track } from "../analytics";
import { hourLabel, when } from "../conditions";
import { ICE_COLOR, SNOW_STEPS, TRACE, snowStep } from "../snow";
import type { Hour } from "../types";
import { ChartTip, TipRow, useTip } from "./ChartTip";

interface Props {
  /** Hourly forecasts by town. */
  towns: Record<string, Hour[]>;
  /** The forecast hour the map's town plates are showing, or null for their usual totals. */
  at: number | null;
  onAt: (t: number | null) => void;
  /** Whether the hours are advancing. The map holds this: on phones its own button plays too. */
  playing: boolean;
  onPlaying: (playing: boolean) => void;
  now: number;
}

const HEIGHT = 34;
const STEP_MS = 520;

/** The hours every town's forecast shares from now on, or [] when no town expects snow. */
export function snowHours(towns: Record<string, Hour[]>, nowMs: number): number[] {
  const lists = Object.values(towns);
  if (!lists.some((hours) => hours.some((h) => h.snow >= 0.05 || h.ice > 0))) return [];
  const from = Math.floor(nowMs / 3_600_000) * 3600;
  return (lists[0] ?? []).map((h) => h.t).filter((t) => t >= from);
}

/**
 * The snow forecast as a strip under the map: press play and each town's plate on the map
 * counts up the snow forecast to have fallen by that hour, darker the harder it is falling.
 * Weather only: the roads on the map stay as 511 last reported them.
 */
export function SnowPlay({ towns, at, onAt, playing, onPlaying: setPlaying, now }: Props) {
  const hours = useMemo(() => snowHours(towns, now), [towns, Math.floor(now / 3_600_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  // For each hour: how many towns have snow falling, and how hard at the hardest-hit town.
  const bars = useMemo(
    () =>
      hours.map((t) => {
        const here = Object.values(towns).flatMap((list) => list.filter((h) => h.t === t));
        const snowing = here.filter((h) => h.snow >= TRACE || h.ice > 0);
        return {
          t,
          share: here.length ? snowing.length / here.length : 0,
          peak: Math.max(0, ...here.map((h) => h.snow)),
          ice: here.some((h) => h.ice > 0) && !here.some((h) => h.snow >= TRACE),
        };
      }),
    [hours, towns],
  );
  const index = at === null ? -1 : hours.indexOf(at);

  useEffect(() => {
    if (!playing) return;
    // Started from the map's own button, with nothing showing yet: begin at the first hour.
    if (index < 0) return onAt(hours[0]!);
    const timer = setTimeout(() => {
      if (index >= hours.length - 1) {
        setPlaying(false);
        onAt(null);
      } else onAt(hours[index + 1]!);
    }, STEP_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, index]);

  const { tip, show, hide } = useTip<number>();
  if (hours.length < 6) return null;
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const i = Math.min(hours.length - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * hours.length)));
    if (tip?.data !== i) show({ left: box.left + (i / hours.length) * box.width, width: box.width / hours.length, top: box.top, bottom: box.bottom }, i);
  };
  const count = Object.keys(towns).length;
  const play = () => {
    if (playing) return setPlaying(false);
    track("snow_play");
    if (index < 0 || index >= hours.length - 1) onAt(hours[0]!);
    setPlaying(true);
  };
  const said = (i: number) => {
    const bar = bars[i]!;
    const count = Math.round(bar.share * Object.keys(towns).length);
    return `${when(bar.t, now)}: ${count === 0 ? "no snow forecast in any town" : `snow forecast in ${count} of ${Object.keys(towns).length} towns`}`;
  };

  return (
    <div className="replay replay--snow">
      <div className="replay__head">
        <button type="button" className="replay__play" aria-pressed={playing} onClick={play}>
          {playing ? "Pause" : "Play the snow forecast"}
        </button>
        <p aria-live={playing ? "off" : "polite"}>
          {index < 0 ? (
            <>
              <strong>The next {hours.length} hours</strong>, town by town on the map
            </>
          ) : (
            <>
              Towns show snow forecast to fall by <strong>{when(hours[index]!, now)}</strong>
            </>
          )}
        </p>
        {index >= 0 && !playing && (
          <button type="button" className="replay__now" onClick={() => onAt(null)}>
            Back to totals
          </button>
        )}
      </div>
      <div className="replay__track" data-tips onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === "mouse" && hide()}>
        <svg viewBox={`0 0 ${hours.length * 10} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          {bars.map((bar, i) => {
            const h = Math.max(bar.share * HEIGHT, bar.share > 0 ? 3 : 0);
            return (
              <g key={bar.t} opacity={index >= 0 && i > index ? 0.35 : 1}>
                <rect x={i * 10} y={0} width={8.5} height={HEIGHT} fill="rgb(22 48 44 / 0.045)" />
                {h > 0 && <rect x={i * 10} y={HEIGHT - h} width={8.5} height={h} fill={bar.ice ? ICE_COLOR : SNOW_STEPS[snowStep(bar.peak)]!.color} />}
              </g>
            );
          })}
        </svg>
        <input
          type="range"
          min={0}
          max={hours.length - 1}
          step={1}
          value={Math.max(index, 0)}
          aria-label={`Snow forecast over the next ${hours.length} hours`}
          aria-valuetext={said(Math.max(index, 0))}
          onChange={(event) => {
            setPlaying(false);
            if (index < 0) track("snow_scrub");
            onAt(hours[Number(event.target.value)]!);
          }}
        />
      </div>
      {tip && bars[tip.data] && (
        <ChartTip spot={tip.spot} kicker={when(bars[tip.data]!.t, now)} title={bars[tip.data]!.share === 0 ? "No snow forecast" : `Snow in ${Math.round(bars[tip.data]!.share * count)} of ${count} towns`}>
          {bars[tip.data]!.peak >= TRACE && (
            <TipRow color={SNOW_STEPS[snowStep(bars[tip.data]!.peak)]!.color} label="Hardest-hit town" value={bars[tip.data]!.peak < 0.1 ? "<0.1″/hr" : `${bars[tip.data]!.peak.toFixed(1)}″/hr`} />
          )}
          <span className="snowtip__note">Forecast, not road conditions</span>
        </ChartTip>
      )}
      <p className="replay__axis" aria-hidden="true">
        <span>{hourLabel(hours[0]!)}</span>
        <span>{index < 0 ? "Taller bar: snow in more towns" : said(index)}</span>
        <span>{when(hours.at(-1)!, now)}</span>
      </p>
    </div>
  );
}
