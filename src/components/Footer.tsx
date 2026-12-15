import badgeUrl from "../assets/wpr-typewriter-badge.png";
import { SALES_EMAIL } from "../sponsor";

export function Footer({ sensors }: { sensors: boolean }) {
  return (
    <footer className="footer">
      <img src={badgeUrl} alt="" width="44" height="44" />
      <div>
        <p>
          Road conditions, crashes, closures, cameras and message boards come from{" "}
          <a href="https://511wi.gov">511 Wisconsin</a> (WisDOT) and are checked every 10 minutes. Forecasts,
          alerts and the Wausau observation are from the{" "}
          <a href="https://www.weather.gov/grb/">National Weather Service</a>.
          {sensors && (
            <>
              {" "}
              Roadside sensor readings and radar are relayed by the{" "}
              <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>.
            </>
          )}
        </p>
        <p>
          State and U.S. highways only: county roads and city streets are not reported. Conditions change
          quickly, and this page is no substitute for your own judgment behind the wheel. In an emergency,
          call 911.
        </p>
        <p>Not affiliated with or endorsed by the Wisconsin Department of Transportation or the National Weather Service.</p>
        <p className="footer__wpr">
          <a href="https://wausaupilotandreview.com/">Wausau Pilot &amp; Review</a> · 715-301-5539 ·{" "}
          <a href={`mailto:${SALES_EMAIL}?subject=${encodeURIComponent("Road conditions sponsorship")}`}>
            Advertise on this page
          </a>
        </p>
      </div>
    </footer>
  );
}
