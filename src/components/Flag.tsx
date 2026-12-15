import badgeUrl from "../assets/wpr-typewriter-badge.png";
import wordmarkUrl from "../assets/wpr-wordmark.png";

const TODAY = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Chicago",
});

/** WPR's flag: seal and wordmark, tagline, dateline, between a thick and a thin rule. */
export function Flag({ now }: { now: number }) {
  return (
    <div className="flag">
      <a
        className="flag__lockup"
        href="https://wausaupilotandreview.com/"
        target="_blank"
        rel="noopener noreferrer"
      >
        <img className="flag__badge" src={badgeUrl} alt="" width="52" height="52" />
        <img className="flag__wordmark" src={wordmarkUrl} alt="Wausau Pilot & Review" width="640" height="82" />
      </a>
      <p className="flag__tagline">Where Locals Look First For News</p>
      <p className="flag__dateline">
        <span>{TODAY.format(now)}</span>
        <span className="flag__place">Wausau, Wisconsin</span>
      </p>
    </div>
  );
}
