import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Alerts } from "./components/Alerts";
import { Cameras } from "./components/Cameras";
import { Events } from "./components/Events";
import { Flag } from "./components/Flag";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { Outlook } from "./components/Outlook";
import { RouteCards } from "./components/RouteCards";
import { RouteSheet } from "./components/RouteSheet";
import { Signs } from "./components/Signs";
import { SponsorBanner } from "./components/SponsorBanner";
import { initAnalytics, track } from "./analytics";
import type { Conditions } from "./types";

// The map library is a third of the page's code; the headline and cards do not wait for it.
const RoadMap = lazy(() => import("./components/RoadMap").then((module) => ({ default: module.RoadMap })));

const REFRESH_MS = 5 * 60 * 1000;
const STALE_SECONDS = 30 * 60;

async function load(): Promise<Conditions> {
  const response = await fetch(`data/conditions.json?t=${Date.now()}`);
  if (!response.ok) throw new Error(`conditions.json returned ${response.status}`);
  return response.json();
}

// The selected area lives in the URL hash so a reader can bookmark their commute.
const areaFromHash = () => decodeURIComponent(window.location.hash.slice(1));

// A reader's last pick, so the Marshfield commuter lands on Marshfield. A link with
// a route in it still wins. Storage can be blocked (private mode, some embeds): then
// the page simply opens on Marathon County as before.
const REMEMBER_KEY = "wpr-road-conditions:area";
const remembered = () => {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? "";
  } catch {
    return "";
  }
};
const remember = (id: string) => {
  try {
    localStorage.setItem(REMEMBER_KEY, id);
  } catch {
    /* nothing to do */
  }
};

function Skeleton() {
  return (
    <div className="skeleton" role="status" aria-label="Loading road conditions">
      <div className="skeleton__hero" />
      <div className="skeleton__row">
        <span />
        <span />
        <span />
      </div>
      <div className="skeleton__map" />
    </div>
  );
}

export function App() {
  const [data, setData] = useState<Conditions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wanted, setWanted] = useState(() => areaFromHash() || remembered());
  const [now, setNow] = useState(Date.now());
  const [cameraId, setCameraId] = useState<number | null>(null);
  // The card under the pointer (or keyboard focus): the map previews it before it is picked.
  const [hoverId, setHoverId] = useState<string | null>(null);

  useEffect(initAnalytics, []);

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
    const clock = setInterval(() => setNow(Date.now()), 60 * 1000);
    const onHash = () => setWanted(areaFromHash() || remembered());
    window.addEventListener("hashchange", onHash);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  const area = data?.areas.find((a) => a.id === wanted) ?? data?.areas[0];
  const areaId = area?.id ?? "";

  const mine = useMemo(() => {
    if (!data || !area) return null;
    const inArea = <T extends { areas: string[] }>(items: T[]) => items.filter((i) => i.areas.includes(area.id));
    // Cameras in travel order along a route; the county keeps 511's order.
    const along = new Map(area.strip?.marks.filter((m) => m.kind === "camera").map((m) => [m.id, m.at]));
    return {
      segments: inArea(data.segments),
      events: inArea(data.events),
      alerts: inArea(data.alerts),
      signs: inArea(data.signs),
      cameras: inArea(data.cameras).sort((a, b) => (along.get(a.id) ?? 0) - (along.get(b.id) ?? 0)),
    };
  }, [data, area]);

  if (error && !data) {
    return (
      <main className="app">
        <Flag now={now} />
        <p className="notice notice--error">
          Road data is unavailable right now. Check <a href="https://511wi.gov">511wi.gov</a>. ({error})
        </p>
      </main>
    );
  }
  if (!data || !area || !mine) {
    return (
      <main className="app">
        <Flag now={now} />
        <Skeleton />
      </main>
    );
  }

  const select = (id: string, from: "card" | "hub" | "map" = "card") => {
    setWanted(id);
    remember(id);
    history.replaceState(null, "", `#${id}`);
    track("route_select", { area: id, from });
  };
  const scrollTo = (selector: string) =>
    requestAnimationFrame(() => {
      const target = document.querySelector(selector);
      if (!target) return;
      // Embedded, the frame is full height and cannot scroll; the host page does it (embed.js).
      if (window.parent !== window) {
        const top = target.getBoundingClientRect().top + window.scrollY;
        window.parent.postMessage({ source: "wpr-road-conditions", scrollTo: top }, "*");
      } else {
        const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      }
    });
  // From the hero graphic: select, then bring the cards and the map into view.
  const pick = (id: string) => {
    select(id, "hub");
    scrollTo(".routes-section");
  };
  const openCamera = (id: number | null) => {
    setCameraId(id);
    if (id !== null) track("camera_open", { camera: String(id) });
  };
  const stale = now / 1000 - data.generatedAt > STALE_SECONDS;
  const daylight = now / 1000 >= data.sun.rise && now / 1000 < data.sun.set;

  return (
    <main className="app">
      <Flag now={now} />
      <Hero data={data} now={now} stale={stale} selected={areaId} onSelect={pick} />
      <SponsorBanner />
      <Alerts alerts={mine.alerts} available={data.alertsAvailable ?? true} notices={data.notices ?? []} />
      {/* Cards and map side by side where there is room; the route's detail runs under both. */}
      <div className="explore">
      <RouteCards
        areas={data.areas}
        selected={areaId}
        onSelect={select}
        onHover={setHoverId}
        onShowMap={() => scrollTo("#map-title")}
        onShowDetail={() => scrollTo(".sheet")}
        outlook={data.outlook}
      />
      <Suspense
        fallback={
          <div className="explore__map">
            <section className="section map-section" aria-busy="true">
              <div className="section__head">
                <h2>Map</h2>
              </div>
              <div className="map map--loading" />
            </section>
          </div>
        }
      >
        <RoadMap
          data={data}
          areaId={areaId}
          hoverId={hoverId}
          now={now}
          onCamera={openCamera}
          onSelect={(id) => select(id, "map")}
        />
      </Suspense>
      <RouteSheet
        key={areaId}
        area={area}
        segments={mine.segments}
        events={mine.events}
        cameras={mine.cameras}
        travelTimes={data.travelTimes ?? []}
        now={now}
        daylight={daylight}
        onCamera={openCamera}
      />
      </div>
      {data.outlook && <Outlook hours={data.outlook} impact={data.impact} now={now} />}
      <Events events={mine.events} now={now} />
      <Signs signs={mine.signs} now={now} />
      <Cameras cameras={mine.cameras} stamp={data.generatedAt} openId={cameraId} onOpen={openCamera} />
      <Footer sensors={data.stations.length > 0} />
    </main>
  );
}
