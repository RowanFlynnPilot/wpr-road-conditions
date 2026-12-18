import { commuteWords, type Commute as Drive } from "../commute";
import { dayKey, hourLabel, snowShort, weekday } from "../conditions";

interface Props {
  drives: Drive[];
  /** What the forecast is for: "North to Minocqua", "Wausau". */
  label: string;
  now: number;
}

/** The forecast for the next two drive times on the route on screen. Weather only. */
export function Commute({ drives, label, now }: Props) {
  if (drives.length === 0) return null;
  return (
    <section className="section commute" aria-labelledby="commute-title">
      <div className="section__head">
        <h2 id="commute-title">The next commutes</h2>
        <p className="section__note">{label} · Weather Service forecast</p>
      </div>
      <div className="commute__cards">
        {drives.map((drive) => {
          const wet = drive.ice || drive.snow >= 0.05;
          return (
            <article key={drive.t} className={wet ? "commute__card commute__card--wet" : "commute__card"}>
              <h3>
                {dayKey(drive.t) === dayKey(now / 1000) ? "Today" : weekday(drive.t)}, {hourLabel(drive.t)}
                <span>{drive.kind === "morning" ? "Morning drive" : "Drive home"}</span>
              </h3>
              <p className="commute__words">{commuteWords(drive)}</p>
              <ul className="commute__facts">
                <li>
                  <b className="mono">{drive.temp}°</b> {drive.feels < drive.temp - 4 ? `feels like ${drive.feels}°` : "air temperature"}
                </li>
                <li>
                  <b className="mono">{drive.fresh < 0.1 ? "0″" : snowShort(drive.fresh)}</b>{" "}
                  {drive.fresh < 0.1 ? "new snow before then" : `new snow by then${drive.freshTown ? ` (${drive.freshTown})` : ""}`}
                </li>
                {drive.gust !== null && (
                  <li>
                    <b className="mono">{drive.gust}</b> mph gusts
                  </li>
                )}
                <li>{drive.dark ? "Dark for the drive" : "Daylight"}</li>
              </ul>
              {drive.flags.length > 0 && (
                <ul className="commute__flags">
                  {drive.flags.map((flag) => (
                    <li key={flag}>{flag}</li>
                  ))}
                </ul>
              )}
            </article>
          );
        })}
      </div>
      <p className="commute__note">This is the weather forecast, not a road forecast: roads can stay slick after the snow stops.</p>
    </section>
  );
}
