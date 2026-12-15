import { useEffect, useState } from "react";
import { Alerts } from "./components/Alerts";
import { Cameras } from "./components/Cameras";
import { Events } from "./components/Events";
import { RoadMap } from "./components/RoadMap";
import { RouteCards } from "./components/RouteCards";
import { SponsorBanner } from "./components/SponsorBanner";
import { ago } from "./conditions";
import type { Conditions } from "./types";

const REFRESH_MS = 5 * 60 * 1000;
const STALE_SECONDS = 30 * 60;

async function load(): Promise<Conditions> {
  const response = await fetch(`data/conditions.json?t=${Date.now()}`);
  if (!response.ok) throw new Error(`conditions.json returned ${response.status}`);
  return response.json();
}

export function App() {
  const [data, setData] = useState<Conditions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [areaId, setAreaId] = useState("county");
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const refresh = () =>
      load()
        .then((next) => {
          setData(next);
          setError(null);
          setNow(Date.now());
        })
        .catch((e: Error) => setError(e.message));
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  if (error && !data) {
    return <p className="notice notice--error">Road data is unavailable right now. ({error})</p>;
  }
  if (!data) return <p className="notice">Loading road conditions…</p>;

  const stale = now / 1000 - data.generatedAt > STALE_SECONDS;
  const inArea = <T extends { areas: string[] }>(items: T[]) =>
    items.filter((item) => item.areas.includes(areaId));

  return (
    <main className="app">
      <header className="masthead">
        <p className="eyebrow">Wausau Pilot &amp; Review</p>
        <h1>How are the roads right now?</h1>
        <p className="updated">
          Updated <span className="mono">{ago(data.generatedAt, now)}</span> · Winter road conditions
          from 511 Wisconsin
        </p>
        {stale && (
          <p className="notice notice--error">
            This data is more than 30 minutes old. Check 511wi.gov before you travel.
          </p>
        )}
      </header>

      <SponsorBanner />
      <Alerts alerts={inArea(data.alerts)} />
      <RouteCards areas={data.areas} selected={areaId} onSelect={setAreaId} now={now} />
      <RoadMap data={data} areaId={areaId} now={now} />
      <Events events={inArea(data.events)} now={now} />
      <Cameras cameras={inArea(data.cameras)} />

      <footer className="footer">
        <p>
          Road conditions, incidents and cameras: <a href="https://511wi.gov">511 Wisconsin</a>{" "}
          (WisDOT). Weather alerts: <a href="https://www.weather.gov">National Weather Service</a>.
          Conditions change quickly; this page is not a substitute for your own judgment on the
          road. In an emergency call 911.
        </p>
      </footer>
    </main>
  );
}
