import { Suspense, lazy, startTransition, useEffect, useMemo, useRef, useState } from "react";
import { Alerts } from "./components/Alerts";
import { Briefing, stormAlert, worstRoute } from "./components/Briefing";
import { Flag } from "./components/Flag";
import { OUTAGE_LEAST, OutageLine } from "./components/Outages";
import { Hero } from "./components/Hero";
import { RouteCards } from "./components/RouteCards";
import { RouteSheet } from "./components/RouteSheet";
import { SocialCard } from "./components/SocialCard";
import { SponsorBanner } from "./components/SponsorBanner";
import { Mini } from "./components/Mini";
import { StatusStrip } from "./components/StatusStrip";
import { commutes } from "./commute";
import { recap } from "./recap";
import type { TripView } from "./components/TripPlanner";
import { HOME_TOWN, originTowns, withOrigin, withoutLinks } from "./origin";
import { townSlug } from "./trip";
import { initAnalytics, track } from "./analytics";
import type { Conditions } from "./types";
import { changedAreas, whatChanged, type Fresh } from "./fresh";

// The map library is a third of the page's code; the headline and cards do not wait for it.
import { useNear } from "./motion";
// Everything under the route detail arrives as its own file after the headline has drawn.
// Their files are all asked for together (`loadBelow`), not one after another as each is reached.
const FILES = {
  Cameras: () => import("./components/Cameras"),
  Events: () => import("./components/Events"),
  Footer: () => import("./components/Footer"),
  Outlook: () => import("./components/Outlook"),
  Signs: () => import("./components/Signs"),
  StormRecap: () => import("./components/StormRecap"),
  Commute: () => import("./components/Commute"),
  TripPlanner: () => import("./components/TripPlanner"),
};
const loadBelow = () => Object.values(FILES).forEach((load) => void load());
const Cameras = lazy(() => FILES.Cameras().then((module) => ({ default: module.Cameras })));
const Events = lazy(() => FILES.Events().then((module) => ({ default: module.Events })));
const Footer = lazy(() => FILES.Footer().then((module) => ({ default: module.Footer })));
const Outlook = lazy(() => FILES.Outlook().then((module) => ({ default: module.Outlook })));
const Signs = lazy(() => FILES.Signs().then((module) => ({ default: module.Signs })));
const StormRecap = lazy(() => FILES.StormRecap().then((module) => ({ default: module.StormRecap })));
const Commute = lazy(() => FILES.Commute().then((module) => ({ default: module.Commute })));
const TripPlanner = lazy(() => FILES.TripPlanner().then((module) => ({ default: module.TripPlanner })));
const RoadMap = lazy(() => import("./components/RoadMap").then((module) => ({ default: module.RoadMap })));

const REFRESH_MS = 5 * 60 * 1000;
const FRESH_MS = 2 * 60 * 1000;
const NONE: string[] = [];

const NO_IDS: number[] = [];
const VIEW = new URLSearchParams(window.location.search);
const STALE_SECONDS = 30 * 60;

async function load(): Promise<Conditions> {
  // The first request was started by index.html, before this code had even arrived.
  const early = (window as { __roads?: Promise<Response | void> }).__roads;
  (window as { __roads?: unknown }).__roads = undefined;
  const response = (await early) || (await fetch(`data/conditions.json?t=${Date.now()}`));
  if (!response.ok) throw new Error(`conditions.json returned ${response.status}`);
  return response.json();
}

// The selected area lives in the URL hash so a reader can bookmark their commute.
// The fragment names a route ("#north"). A trip link ("#trip=...") is the planner's to read.
const areaFromHash = () => {
  const hash = decodeURIComponent(window.location.hash.slice(1));
  return hash.startsWith("trip=") ? "" : hash;
};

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
const ORIGIN_KEY = "wpr-road-conditions:origin";
const rememberedOrigin = () => {
  try {
    return localStorage.getItem(ORIGIN_KEY) ?? "";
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
  const [raw, setData] = useState<Conditions | null>(null);
  // Where the reader starts from: a town's name, or its slug when it came from a link.
  const [originWanted, setOriginWanted] = useState(() => /^from:([a-z0-9-]+):/.exec(areaFromHash())?.[1] ?? rememberedOrigin());
  const origin = useMemo(() => {
    const towns = raw ? originTowns(raw) : [];
    return towns.find((name) => name === originWanted || townSlug(name) === originWanted) ?? HOME_TOWN;
  }, [raw, originWanted]);
  // The data as the page shows it: from Wausau as published, from anywhere else re-cut into trips.
  const data = useMemo(() => raw && withOrigin(raw, origin), [raw, origin]);
  // As published, from Wausau, for the headline and the social card.
  const published = useMemo(() => raw && withoutLinks(raw), [raw]);
  const [error, setError] = useState<string | null>(null);
  const [wanted, setWanted] = useState(() => areaFromHash() || remembered());
  // True once a link or the reader has named a route in this visit. Until then a
  // storm warning may put the hardest-hit route on screen instead of the remembered one.
  const [chosen, setChosen] = useState(() => areaFromHash() !== "");
  const [now, setNow] = useState(Date.now());
  const [cameraId, setCameraId] = useState<number | null>(null);
  // The card under the pointer (or keyboard focus): the map previews it before it is picked.
  const [hoverId, setHoverId] = useState<string | null>(null);
  // A planned trip drawn on the map in place of the selected area, until a route is picked again.
  const [tripView, setTripView] = useState<TripView | null>(null);
  // The page is built in three steps so the headline is on screen as early as it can be: the
  // banner (0), then the cards, map and route detail (1), then everything under them (2). Each
  // later step is a transition, which React renders in slices without blocking the page.
  // A trip link is headed for the planner, so it gets the whole page at once.
  const [stage, setStage] = useState(() => (window.location.hash.includes("trip=") ? 2 : 0));
  const below = stage >= 2;
  const arrived = data !== null;
  useEffect(() => {
    if (!arrived) return;
    loadBelow();
    if (stage >= 2) return;
    const timer = setTimeout(() => startTransition(() => setStage((now) => now + 1)), stage === 0 ? 0 : 60);
    return () => clearTimeout(timer);
  }, [arrived, stage]);
  // The map's code waits until the reader is near the map, unless the link or a trip asks for it.
  const [mapCell, mapNear] = useNear<HTMLDivElement>(tripView !== null || new URLSearchParams(window.location.search).has("map"));
  useEffect(() => {
    if (!mapNear || document.querySelector('link[href="https://tiles.openfreemap.org"]')) return;
    // Open the connection to the tile host while the map's code is still on its way.
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = "https://tiles.openfreemap.org";
    link.crossOrigin = "";
    document.head.append(link);
  }, [mapNear]);
  const mapWaiting = (
    <div className="explore__map" ref={mapCell}>
      <section className="section map-section" aria-busy="true">
        <div className="section__head">
          <h2 id="map-title">Map</h2>
        </div>
        <div className="map map--loading" />
      </section>
    </div>
  );

  useEffect(initAnalytics, []);

  // What the newest report changed, for two minutes after it arrives while the page is open.
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [freshHeld, setFreshHeld] = useState(false);
  const [focus, setFocus] = useState<{ id: number; n: number } | null>(null);
  const latest = useRef<Conditions | null>(null);
  useEffect(() => {
    if (!fresh || freshHeld) return;
    const timer = setTimeout(() => setFresh(null), FRESH_MS);
    return () => clearTimeout(timer);
  }, [fresh, freshHeld]);

  useEffect(() => {
    let loaded = 0;
    const refresh = () =>
      load()
        .then((next) => {
          loaded = Date.now();
          const was = latest.current;
          if (was && next.generatedAt !== was.generatedAt) {
            setFreshHeld(false);
            setFresh(whatChanged(was, next));
          }
          latest.current = next;
          setData(next);
          setError(null);
          setNow(Date.now());
        })
        .catch((e: Error) => setError(e.message));
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    // A reader coming back to the tab gets the newest report at once, not up to five minutes on.
    const onShow = () => document.visibilityState === "visible" && Date.now() - loaded > 60 * 1000 && refresh();
    document.addEventListener("visibilitychange", onShow);
    const clock = setInterval(() => setNow(Date.now()), 60 * 1000);
    const onHash = () => {
      setWanted(areaFromHash() || remembered());
      if (areaFromHash()) setChosen(true);
      const from = /^from:([a-z0-9-]+):/.exec(areaFromHash())?.[1];
      if (from) setOriginWanted(from);
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  const usual = data?.areas.find((a) => a.id === wanted) ?? data?.areas[0];
  const stormRoute = data && !chosen && stormAlert(data.alerts) ? worstRoute(data.areas) : null;
  const area = stormRoute ?? usual;
  const areaId = area?.id ?? "";

  const mine = useMemo(() => {
    if (!data || !area) return null;
    const inArea = <T extends { areas: string[] }>(items: T[]) => items.filter((i) => i.areas.includes(area.id));
    // Cameras in travel order along a route; the county keeps 511's order.
    const along = new Map(area.strip?.marks.filter((m) => m.kind === "camera").map((m) => [m.id, m.at]));
    const own = inArea(data.cameras);
    // A route with no camera of its own shows the nearest ones, in the order the scraper ranked them.
    const near = area.nearbyCameras ?? [];
    const borrowed = own.length === 0 ? near.flatMap((id) => data.cameras.filter((c) => c.id === id)) : [];
    return {
      borrowed: borrowed.length > 0,
      segments: inArea(data.segments),
      events: inArea(data.events),
      alerts: inArea(data.alerts),
      signs: inArea(data.signs),
      cameras: borrowed.length ? borrowed : own.sort((a, b) => (along.get(a.id) ?? 0) - (along.get(b.id) ?? 0)),
    };
  }, [data, area]);

  // The one-line version for the front page: add ?strip to the address. It never shows a skeleton
  // or an error, only a plain link, because it sits in someone else's layout.
  if (VIEW.has("strip")) return <StatusStrip data={published} now={now} />;
  // The small card for the home page or a sidebar (?mini), and the still the deploy run
  // photographs for the newsletter (?mini&image). "generic" draws it with no report.
  if (VIEW.has("mini")) return <Mini data={VIEW.has("generic") ? null : published} now={now} image={VIEW.has("image")} />;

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
  if (!data || !raw || !published || !area || !mine) {
    return (
      <main className="app">
        <Flag now={now} />
        <Skeleton />
      </main>
    );
  }

  // A plain screenshot-ready summary for the newsroom's own social posts: add ?card to the address.
  if (VIEW.has("card")) return <SocialCard data={published} now={now} />;

  const select = (id: string, from: "card" | "hub" | "map" | "briefing" = "card") => {
    setWanted(id);
    setChosen(true);
    setTripView(null);
    remember(id);
    history.replaceState(null, "", `#${id}`);
    track("route_select", { area: id, from });
  };
  const changeOrigin = (name: string) => {
    setOriginWanted(name);
    setTripView(null);
    try {
      localStorage.setItem(ORIGIN_KEY, name);
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
    track("origin_select", { town: name });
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
  // Hourly forecasts by town; data from before the town picker carried Wausau's alone.
  const towns =
    data.outlooks && Object.keys(data.outlooks).length > 0
      ? data.outlooks
      : data.outlook
        ? { Wausau: data.outlook }
        : null;
  const places = Object.fromEntries(raw!.areas.flatMap((a) => a.strip?.stops.map((stop) => [stop.name, { lat: stop.lat, lon: stop.lon }] as const) ?? []));
  // The towns whose forecast speaks for the area on screen: a route's stops, else the starting town.
  const onRoute = area.strip?.stops.map((stop) => stop.name).filter((name) => towns?.[name]) ?? [];
  const driveTowns = onRoute.length ? onRoute : towns?.[origin] ? [origin] : [];
  const drives = towns ? commutes(Object.fromEntries(driveTowns.map((name) => [name, towns[name]!])), now / 1000) : [];
  const day = recap(raw, now / 1000);
  const storming = stormAlert(data.alerts) !== null || (data.snowReports?.length ?? 0) > 0;
  const stale = now / 1000 - data.generatedAt > STALE_SECONDS;
  const daylight = now / 1000 >= data.sun.rise && now / 1000 < data.sun.set;

  return (
    <main className="app">
      <Flag now={now} />
      <Hero data={data} base={published} origin={origin} now={now} stale={stale} selected={areaId}
        onSelect={pick}
        fresh={fresh}
        onHoldFresh={setFreshHeld}
        onShowStretch={(id) => {
          track("change_open");
          setFocus({ id, n: Date.now() });
          scrollTo("#map-title");
        }}
      />
      <nav className="jump" aria-label="On this page">
        {[
          ["Routes", ".routes-section"],
          ["Map", "#map-title"],
          ...(day ? [[storming ? "Storm so far" : "Last day", "#recap-title"]] : []),
          ...(drives.length ? [[drives.some((d) => d.kind.startsWith("weekend")) ? "Next drives" : "Commutes", "#commute-title"]] : []),
          ...(towns ? [["Plan a trip", "#trip-title"], ["Forecast", "#outlook-title"]] : []),
          ...(mine.events.length ? [["Incidents", "#events-title"]] : []),
          ...(mine.cameras.length ? [["Cameras", "#cameras-title"]] : []),
        ].map(([label, selector]) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              track("jump", { to: label! });
              scrollTo(selector!);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <SponsorBanner />
      <Alerts alerts={mine.alerts} available={data.alertsAvailable ?? true} notices={data.notices ?? []} />
      {data.outages && data.outages.customers >= OUTAGE_LEAST && (
        <OutageLine
          outages={data.outages}
          now={now}
          onShow={() => {
            track("outages_map");
            scrollTo("#map-title");
          }}
        />
      )}
      <Briefing
        alerts={data.alerts}
        area={area}
        usual={usual ?? null}
        stormPick={stormRoute !== null}
        remembered={data.areas.find((a) => a.id === remembered()) ?? null}
        now={now}
        onSelect={(id) => select(id, "briefing")}
      />
      {/* Cards and map side by side where there is room; the route's detail runs under both. */}
      {stage >= 1 && (
      <div className="explore">
      <RouteCards
        areas={data.areas}
        segments={data.segments}
        origin={origin}
        towns={originTowns(raw)}
        onOrigin={changeOrigin}
        tripOnMap={tripView !== null}
        changed={fresh ? changedAreas(fresh, data) : NONE}
        selected={areaId}
        onSelect={select}
        onHover={setHoverId}
        onShowMap={() => {
          track("show_on_map", { area: areaId });
          scrollTo("#map-title");
        }}
        onShowDetail={() => {
          track("show_detail", { area: areaId });
          scrollTo(".sheet");
        }}
        outlook={data.outlook}
      />
      {mapNear ? (
        <Suspense fallback={mapWaiting}>
          <RoadMap
            data={data}
            areaId={areaId}
            hoverId={hoverId}
            now={now}
            focus={focus}
            flash={fresh?.ids ?? NO_IDS}
            onCamera={openCamera}
            onSelect={(id) => select(id, "map")}
            trip={tripView}
            onClearTrip={() => setTripView(null)}
          />
        </Suspense>
      ) : (
        mapWaiting
      )}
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
      )}
      {below && (
        <Suspense fallback={null}>
      {day && <StormRecap recap={day} storm={storming} now={now} />}
      <Commute drives={drives} label={onRoute.length ? area.label : origin} now={now} />
      {towns && (
        <TripPlanner
          key={origin}
          data={raw}
          origin={origin}
          towns={towns}
          now={now}
          suggested={area.strip?.stops.at(-1)?.name ?? null}
          mapped={tripView !== null}
          onMap={(view, scroll) => {
            setTripView(view);
            if (scroll) scrollTo("#map-title");
          }}
          onLinked={() => scrollTo("#trip-title")}
        />
      )}
      {towns && (
        <Outlook
          key={`forecast:${origin}`}
          start={origin}
          towns={towns}
          onRoute={area.strip?.stops.map((stop) => stop.name) ?? []}
          places={places}
          reports={data.snowReports}
          odds={data.snowOdds?.towns}
          storms={data.stormOutlook}
          week={data.weekAhead}
          forecasters={data.forecasters}
          impact={data.impact}
          alerts={data.alerts}
          now={now}
        />
      )}
      <Events events={mine.events} now={now} />
      <Signs signs={mine.signs} now={now} />
      <Cameras
        cameras={mine.cameras}
        borrowed={mine.borrowed}
        stamp={data.generatedAt}
        openId={cameraId}
        onOpen={openCamera}
      />
      <Footer sensors={data.stations.length > 0} />
        </Suspense>
      )}
    </main>
  );
}
