import { useEffect, useState, type PointerEvent } from "react";
import { track } from "../analytics";
import { CONDITION_COLOR, clock, whenExact as when } from "../conditions";
import { RANKED, frameWords, nearest, type Frame } from "../replay";
import type { Condition } from "../types";
import { ChartTip, TipRow, useTip } from "./ChartTip";

interface Props {
  frames: Frame[];
  /** What the chart is counting: "Marathon County", "North to Minocqua". */
  label: string;
  /** The run the map is showing, or null for now. */
  at: number | null;
  onAt: (t: number | null) => void;
  now: number;
  /** A trip: say shares of the drive, not miles. */
  shares?: boolean;
}

const HEIGHT = 46;
// Worst at the bottom, where the eye reads how much of the road is in trouble.
const STACK: Condition[] = [...RANKED].reverse();
const STEP_MS = 650;

/** The last day of road reports as a strip under the map: drag it, or press play, and the map goes back in time. */
export function Replay({ frames, label, at, onAt, now, shares = false }: Props) {
  const [playing, setPlaying] = useState(false);
  const first = frames[0]!.t;
  const last = frames.at(-1)!.t;
  const span = last - first;
  const shown = at === null ? frames.at(-1)! : nearest(frames, at);
  const index = frames.indexOf(shown);
  const total = Math.max(...frames.map((f) => RANKED.reduce((sum, c) => sum + f.miles[c], 0) + f.miles["No Report"]), 1);
  const hours = Math.round(span / 3600);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (index >= frames.length - 1) {
        setPlaying(false);
        onAt(null);
      } else onAt(frames[index + 1]!.t);
    }, STEP_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, index]);

  const play = () => {
    if (playing) return setPlaying(false);
    track("replay_play");
    onAt(frames[0]!.t);
    setPlaying(true);
  };
  const { tip, show, hide } = useTip<Frame>();
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const frame = nearest(frames, first + ((event.clientX - box.left) / box.width) * span);
    if (tip?.data !== frame) show({ left: box.left + ((frame.t - first) / span) * box.width - 3, width: 6, top: box.top, bottom: box.bottom }, frame);
  };
  const said = (frame: Frame) => `${when(frame.t, now)}: ${frameWords(frame, shares)}`;

  return (
    <div className="replay">
      <div className="replay__head">
        <button type="button" className="replay__play" aria-pressed={playing} onClick={play}>
          {playing ? "Pause" : `Replay the last ${hours} hours`}
        </button>
        <p aria-live={playing ? "off" : "polite"}>
          {at === null ? (
            <>
              <strong>{label}</strong>, as 511 reported it
            </>
          ) : (
            <>
              Map shows <strong>{when(shown.t, now)}</strong>, not now
            </>
          )}
        </p>
        {at !== null && !playing && (
          <button type="button" className="replay__now" onClick={() => onAt(null)}>
            Back to now
          </button>
        )}
      </div>
      <div className="replay__track" data-tips onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType === "mouse" && hide()}>
        <svg viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          {frames.map((frame, i) => {
            const x = ((frame.t - first) / span) * 1000;
            const next = i + 1 < frames.length ? ((frames[i + 1]!.t - first) / span) * 1000 : 1000;
            // The last run has no width of its own in time: give it the width of the one before.
            const width = i + 1 < frames.length ? next - x : 0;
            let y = HEIGHT;
            return (
              <g key={frame.t} opacity={frame === shown && at !== null ? 1 : at !== null && frame.t > shown.t ? 0.3 : 1}>
                {STACK.map((condition) => {
                  const h = (frame.miles[condition] / total) * HEIGHT;
                  y -= h;
                  return h > 0 && width > 0 ? (
                    <rect key={condition} x={x} y={y} width={Math.max(width - 1.5, 1)} height={h} fill={CONDITION_COLOR[condition]} opacity={condition === "Normal" ? 0.35 : 1} />
                  ) : null;
                })}
              </g>
            );
          })}
        </svg>
        <input
          type="range"
          min={first}
          max={last}
          step={60}
          value={shown.t}
          aria-label={`Road conditions over the last ${hours} hours, ${label}`}
          aria-valuetext={said(shown)}
          onChange={(event) => {
            setPlaying(false);
            const frame = nearest(frames, Number(event.target.value));
            if (at === null) track("replay_scrub");
            onAt(frame === frames.at(-1) ? null : frame.t);
          }}
        />
      </div>
      {tip && (
        <ChartTip spot={tip.spot} kicker={when(tip.data.t, now)} title={frameWords(tip.data, shares) === "all normal" ? "All normal" : shares ? "On this drive" : label}>
          {shares ? (
            frameWords(tip.data, true) !== "all normal" && <span className="snowtip__note">{frameWords(tip.data, true)}</span>
          ) : (
            STACK.filter((c) => c !== "Normal" && tip.data.miles[c] > 0.05).map((c) => (
              <TipRow key={c} color={CONDITION_COLOR[c]} label={c} value={`${Math.round(tip.data.miles[c])} mi`} />
            ))
          )}
          <span className="snowtip__note">Drag to show this report on the map</span>
        </ChartTip>
      )}
      <p className="replay__axis" aria-hidden="true">
        <span>{clock(first)}</span>
        <span>{said(shown)}</span>
        <span>Now</span>
      </p>
    </div>
  );
}
