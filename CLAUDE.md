# wpr-road-conditions

Reader-facing winter road conditions tool for Wausau Pilot & Review: Marathon County plus the
travel corridors out of Wausau. Embedded in WordPress by iframe.

## Pipeline

```
scraper/fetch.py (GitHub Actions, every 10 min)
  -> 511WI winter roads + events + cameras, NWS active alerts
  -> scraper/build.py filters to coverage and summarizes each area (county + routes)
  -> public/data/conditions.json (gitignored, never committed)
  -> vite build -> GitHub Pages -> WordPress iframe
```

One workflow (`.github/workflows/deploy.yml`) fetches, builds and deploys on every run. Data is
never committed. If the fetch or build raises, the run fails, the last good deploy stays live, and
the page shows its own "more than 30 minutes old" warning. There is no cached fallback.

## Layout

- `scraper/config.py` — routes (roadway names, bounding box, counties), condition order, NWS alert types
- `scraper/build.py` — pure transform, raises on anything unexpected
- `scraper/fetch.py` — HTTP + file write only
- `scraper/sample.py`, `make_sample.py` — invented data for tests and local front-end work
- `scraper/probe.py` — prints what 511WI really returns (road names, polyline type, a camera record); run it first once the key exists
- `src/` — React/Vite/TypeScript, Leaflet map; `src/types.ts` mirrors the JSON
- `src/sponsor.ts` — single "Presented by" slot; `null` hides it

## Commands (PowerShell)

```
python -m pip install -r scraper/requirements.txt; npm install
python -m pytest scraper -q
python -m scraper.make_sample; npm run dev      # sample data, no key needed
$env:WI511_KEY = "..."; python -m scraper.probe               # first: check assumptions
python -m scraper.fetch; npm run dev                           # real data
```

## 511WI API facts

- Key required, throttle is 10 calls / 60 seconds. We make 3 calls per run. Never call it from the browser.
- Winter roads: `GET /api/v3/get/winterroads` — fields `Id`, `LocationDescription`,
  `Overall Condition` (key has a space), `AreaName` (ONE county, title case: "Marathon"),
  `RoadwayName`, `EncodedPolyline` (list of strings), `LastUpdated` (unix), `RoadSurface`
- ~1,175 segments statewide; 21 in Marathon County
- Events: `GET /api/v2/get/event`; cameras: `GET /api/v2/get/cameras`
- Conditions: Normal, Partially Covered, Completely Covered, Travel Not Advised, No Report
- Roadway names differ by feed. Segments/events: "US-51", "WI-29", "I-39, I-90, I-94", "US-51-BR".
  Cameras: "I-39/US 51", "WIS 29", "I-39/90/94". `scraper/roads.py` normalizes all of them to tokens.
- Event types seen: roadwork, closures, accidentsAndIncidents, specialEvents (undocumented).
  `County` can be null (events) or "" (cameras). Directions are single letters in mixed case.
- Camera `Views[].Url` (`https://511wi.gov/map/Cctv/{id}`) is a direct image.

## Verified against a real pull (Dec 15, 2026)

Road-name spellings, county format, polyline shape, camera image URLs and event types are all
confirmed (see "511WI API facts"). `python -m scraper.probe` re-prints them if 511WI changes something.

Still unverified:

1. Whether winter road segments are returned outside winter season (affects the zero-segment check in summer).
2. An unknown event type or condition raises and fails the run. 511WI's docs were already missing one
   event type, so expect this to fire someday; add the new value to `config.py`.

## Data model

Every card is an "area": `county` (Marathon County, always first and selected by default) plus one per
route. Segments, events, cameras and alerts each carry `areas: string[]`. One area is always selected;
the lists show only that area and the map dims everything else. NWS alerts match on SAME county codes
(`config.COUNTY_SAME`), not on the free-text area description. Card counts: closures and
crashes/incidents, plus scheduled closures as their own count. Events from the WZDx work-zone feed are
`planned`: shown amber, folded under "Roadwork and scheduled closures", and never called "Road closed"
(real example: overnight-only ramp closures listed all day as full closures).

## Still to decide

- iframe height is fixed in the embed. If other WPR embeds already use a postMessage auto-resize snippet, reuse it here.
- No analytics yet. Needed before selling the sponsor slot.
- Phone test: one-finger drag on the map can trap page scroll inside the iframe.
- Scheduled (WZDx) closures show as "scheduled" even while in effect; the tool does not parse their hours to say whether one is active right now.
- An NWS outage currently fails the whole run, so road data stops updating too (fail-fast by design; revisit if it bites).

- Map tiles are OpenStreetMap's public tile server. Fine for launch; a storm-day traffic spike may need a tile provider with a real quota.
- GitHub disables scheduled workflows after 60 days without repo activity, and cron runs can start late under load.
- Sponsor: fill `src/sponsor.ts` once sold.

## Design system

Teal `#3A867C`, cream `#F6F2E9`, Fraunces display, Public Sans body, JetBrains Mono for data.
Condition colors follow 511 Wisconsin's legend. Condition is always shown as text too, never color alone.
