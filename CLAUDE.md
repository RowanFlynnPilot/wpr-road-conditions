# wpr-road-conditions

Reader-facing winter road conditions tool for Wausau Pilot & Review: Marathon County, every reported
highway in the ten counties around it, and ten routes out of Wausau. Embedded in WordPress by iframe.

## Pipeline

```
scraper/fetch.py (GitHub Actions, about every 10 min)
  -> required: 511WI winter roads + events + cameras, NWS active alerts
  -> optional: NWS forecast grids (15 towns), Wausau airport observation, NWS storm severity
     index, roadside sensors (Iowa Environmental Mesonet), 511WI message signs, camera video streams
  -> scraper/build.py filters to coverage and summarizes each area (county + routes)
  -> public/data/conditions.json (gitignored, never committed)
  -> vite build -> GitHub Pages -> WordPress iframe
```

One workflow (`.github/workflows/deploy.yml`) fetches, builds and deploys on every run. GitHub
throttles scheduled runs badly (the 10-minute cron did not fire once in the repo's first two hours),
so each run's `next` job waits eight minutes and dispatches the following run itself; the cron is only
the safety net that restarts that chain. Data is
never committed. If the fetch or build raises (a required 511WI call fails, or its shape changes), the run fails, the last good deploy stays live, and
the page shows its own "more than 30 minutes old" warning. There is no cached fallback.

That fail-fast rule covers the three required sources only (511WI roads, events, cameras). NWS alerts
go through `fetch.optional` too: if the Weather Service is down the run still publishes, with
`alertsAvailable: false`, and the page says alerts are unavailable. Each optional source is fetched through
`fetch.optional` (one retry, then a `::warning::` and `None`) and checked by `fetch.build_safely`; a
missing or malformed one becomes `null`/`[]` in the JSON and the page hides that piece. Road data
never waits on a forecast.

## Layout

- `scraper/config.py` — routes (legs of roadway names + bounding box + counties, stops), the ten-county
  region, condition order, NWS alert types
- `scraper/build.py` — pure transform, raises on anything unexpected
- `scraper/weather.py` — pure: NWS grid intervals to hourly values, observation, severity index, sun times
- `scraper/geo.py` — places a point along a route's axis (the straight lines between its stops)
- `scraper/fetch.py` — HTTP + file write only
- `scraper/sample.py`, `make_sample.py` — invented data for tests and local front-end work
- `scraper/rehearse.py` — turns the live pull into an invented storm or off-season pull for local
  checks of states the page rarely sees (no key needed); never deploy its output
- `scraper/probe.py` — prints what 511WI really returns (road names, polyline type, a camera record); run it first once the key exists
- `src/` — React/Vite/TypeScript, MapLibre GL map (see "Basemap, forecast reading, motion"); `src/types.ts` mirrors the JSON
- `src/components/` — Flag (WPR masthead), Hero (verdict + Wausau now), RouteCards, RouteSheet + Strip
  (selected area), RoadMap, Outlook (hourly chart), Events, Signs, Cameras (grid + lightbox), Footer
- `src/conditions.ts` — colors, labels, formatting, and `verdict()`, which writes the headline
- The hero's `Tally` (in `Hero.tsx`) counts the county and routes by worst condition; its colored dots
  double as the key to the route graphic. A jump bar (`.jump`, in `App`) sits under the hero.
- `src/components/Hub.tsx` — the small map in the hero: each route's real highway shapes (from `segments`) in condition colors over the county outlines, placed by latitude and longitude, clickable. Label offsets are hand-placed per route id (`LABELS`); a new route gets a default.
- `src/sponsor.ts` — single "Presented by" slot; while `null` the slot shows a "Sponsorship available"
  card; `?demo` previews a sold slot
- `src/analytics.ts` — Google Analytics 4 on WPR's own site property (`G-CXWNY53DN1`, the same as the
  Care Ledger and Property Transactions tools), cookieless, off on localhost and for Do Not Track.
  Hits carry the `rowanflynnpilot.github.io` hostname. Events: `sponsor_click`, `sponsor_inquiry`,
  `route_select`, `camera_open`
- `public/embed.js`, `embed.txt`, `embed-test.html` — host side of the WordPress embed. The snippet
  must stay free of inline JavaScript: WPR's WordPress blocks the save ("not a valid JSON response")
- `scripts/og-card.py` — regenerates `public/og-card.png`, the share card (needs Pillow)
- `.claude/launch.json` — dev server for the in-app browser preview (port 5183)

## Commands (PowerShell)

```
python -m pip install -r scraper/requirements.txt; npm install
python -m pytest scraper -q
python -m scraper.make_sample; npm run dev      # sample data, no key needed
python -m scraper.rehearse storm; npm run dev   # or `offseason`: the live pull, changed (invented)
$env:WI511_KEY = "..."; python -m scraper.probe               # first: check assumptions
python -m scraper.fetch; npm run dev                           # real data
```

## 511WI API facts

- Key required, throttle is 10 calls / 60 seconds. We make 4 calls per run. Never call it from the browser.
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
- Camera `Views[].Url` (`https://511wi.gov/map/Cctv/{id}`) is a direct image, 352x259 for a working
  camera. A camera that is down returns a 1920x1166 "stream not available" card at the same address;
  the page tells them apart by that size and hides the dead ones.
- Live video: the keyed API does not carry it. 511WI's own camera page reads
  `https://511wi.gov/List/GetData/Cameras` (no key, undocumented, 100 rows a page), whose
  `images[].videoUrl` is an HLS stream on `cctv1.dot.wi.gov` (352x240, CORS open, no sign-in).
  `fetch.fetch_streams` reads it as an optional source; `build.build_streams` keeps only open WisDOT
  HTTPS streams. The viewer plays it with hls.js, loaded only when a camera is opened, and falls back
  to the still. Never autoplay streams in the grid: that is WisDOT's bandwidth.

## Verified against a real pull (Dec 15, 2026)

Road-name spellings, county format, polyline shape, camera image URLs and event types are all
confirmed (see "511WI API facts"). `python -m scraper.probe` re-prints them if 511WI changes something.

Still unverified:

1. What 511WI returns outside winter. The build no longer needs segments: with none, `inSeason` is
   false, every area reads "No Report", the headline says 511 is not reporting winter conditions, and
   events, cameras and weather carry on. Check the page on the first off-season run.
2. An unknown event type or condition no longer fails the run. The event keeps its type (the page
   labels it "Incident"), an unknown condition is shown as "No Report", and the fetch logs a
   `::warning::` naming the value; add it to `config.py`.

## Other sources (all keyless, verified Dec 15, 2026)

- NWS forecast grid: `api.weather.gov/gridpoints/{office}/{x},{y}`. Values come with ISO-8601 intervals
  of mixed length (PT1H, PT6H, P1DT9H); snowfall and ice are totals for the interval, so they are spread
  evenly per hour. Grid cells per town are hardcoded in `config.py` (`Stop.grid`); the probe re-checks them.
  api.weather.gov returns the occasional 5xx, hence the retry.
- Wausau now: `api.weather.gov/stations/KAUW/observations/latest`. Any field can be null.
- Storm severity (WSSI): `mapservices.weather.noaa.gov/.../wpc_wssi/MapServer/{1,2,3}/query` at Wausau's
  point. No features means no impact. Level strings seen: "WINTER WEATHER AREA".
- Roadside sensors: `mesonet.agron.iastate.edu/api/1/currents.json?network=WI_RWIS`. Air temperature,
  visibility and pavement state (`scond0`) are populated; pavement temperature (`tsf0`) is null for every
  Wisconsin station, so the page never claims one.
- Radar: IEM NEXRAD tiles, loaded by the browser. Off by default unless there is an alert or snow
  falling, because base reflectivity shows ground clutter around the radar sites on a clear day.

Message signs were confirmed on the first deployed run (13 in coverage). Most boards idle on
"KNOW BEFORE YOU GO / 511WI.GOV"; `config.SIGN_FILLER` drops those pages. The probe also prints 511WI alerts and travel times.

511WI alerts (`notices`): `Regions` lists county names ("Marathon", "Fond Du Lac"), not WisDOT
regions (read from the Actions log, Dec 18, 2026: one alert naming all 72 counties, dropped by the
old region-name filter on every run). `build_notices` keeps an alert that names a county in
`REGION_COUNTIES`, or has no regions.

Not available anywhere: plow locations (WisDOT has no public feed; counties plow under contract),
county-road conditions, and a feed for Wausau snow emergencies.

## Data model

Every card is an "area": `county` (Marathon County, always first and selected by default), `region`
(Central Wisconsin: every reported highway in Marathon, Lincoln, Langlade, Shawano, Waupaca, Portage,
Wood, Clark, Taylor and Oneida counties, about 165 stretches) plus one per route. A route is one or
more legs (highway + box + counties), so a trip can change highways: Marshfield is WIS 29 then WIS 97.
The five long corridors were checked against a real pull. The five shorter routes (`marshfield`,
`rapids`, `antigo`, `medford`, `rhinelander`) were planned from 511WI's public segment list; their
Marathon County legs are verified against real geometry, their legs in other counties are not, so
check each strip after the first deployed run. The region has no strip and stays out of the headline
unless the trouble is somewhere no route goes. Segments, events, cameras and alerts each carry `areas: string[]`. One area is always selected;
the lists show only that area and the map dims everything else. NWS alerts match on SAME county codes
(`config.COUNTY_SAME`), not on the free-text area description. Card counts: closures and
crashes/incidents, plus scheduled closures as their own count. Events from the WZDx work-zone feed are
`planned`: shown amber, folded under "Roadwork and scheduled closures", and never called "Road closed"
(real example: overnight-only ramp closures listed all day as full closures).

Each area has a `group` (`area`, `near`, `far`; `config.AREA_GROUP`) that decides which row of cards it
sits in. Highway shapes are thinned before they are written (`polyline.simplify`,
`config.SHAPE_TOLERANCE_DEGREES`, about 55 feet): 55,000 points became 3,400 and the file went from
1.2 MB to about 160 kB. Miles are measured on the full shape. The page remembers a reader's last pick in
`localStorage`; a route in the link still wins.

Scheduled (WZDx) events carry a `window` ({start, end}, unix): the hours in effect now or next, parsed
by `scraper/schedule.py` from the description ("Daily from 12/15/2026 to 12/16/2026, 08:30 PM - 04:00
AM, T, W"; also "Weekly from ... 10:00 PM Sun - 08:00 AM Fri"). No such sentence means `null`. The page
says "In effect now, until 4 a.m." or "Not in effect now. Starts 8:30 p.m.".

A leg with `reach=True` also takes a stretch that only crosses its box, for the part inside
(`segment.share[route_id]` is that fraction of its miles). Marshfield uses it for the WIS 29 stretch
511 reports as far as the Clark County line.

`travelTimes` are the links 511WI times in Marathon County (six, all around the Wausau interchange),
from the keyless `https://511wi.gov/List/GetData/TravelTimes` listing; links not refreshed in 45
minutes are dropped. They show on the Marathon County panel only.

Each route area also carries a `strip`: the route as a line from 0 to 1 along its stops (towns), with
condition `spans`, event and camera `marks`, and a 24-hour forecast per stop. The county has no strip.
Top-level `current`, `outlook` (36 hourly rows for Wausau), `sun`, `impact`, `stations` and `signs` come
from the optional sources. The selected area is in the URL hash (`#north`).

## Cards and map

`App` wraps RouteCards, RoadMap and RouteSheet in `.explore`: at 700px and wider the cards sit in a
left column (two across from 900px, one across below) and the map is `position: sticky` beside them;
narrower, they stack as cards, map, route detail. Hovering or focusing a card sets `hoverId`, which
the map draws with a dark casing without moving. A highway's popup lists the routes that use it as
buttons (`RouteLinks`). Embedded, the frame never scrolls, so sticky cannot work: `public/embed.js`
posts `{source: "wpr-road-conditions-host", top, height}` on scroll and `usePinned` in `RoadMap.tsx`
moves the map with a transform. The iframe-only fallback (Option B) scrolls itself, so sticky works there.

## Map extras

- County outlines: `src/assets/counties.ts`, from the Census Bureau's TIGERweb service, committed.
- Town plates with 24-hour forecast snow come from each strip stop's `lat`/`lon`/`forecast`.
  The basemap leaves those towns' own names out (`basemapStyle.restyle`).
- Radar loop: IEM serves past frames as layers `nexrad-n0q-900913-m05m` ... `-m55m`. Six frames are
  loaded only when the reader presses play.
- Full screen is a fixed overlay (`?map` in the address opens on it). Embedded, the button opens the
  page itself in a new tab, because an overlay inside the frame would be as tall as the article.
- Camera pins preview the still on hover; road stretches show name and condition on hover (not on touch).

## Trends, trips and storm mode

- "Worse/Better than an hour ago": nothing is stored. Each run reads back its own last published
  `conditions.json` (`config.PUBLISHED_URL`, optional source `previous`), carries two hours of
  full `history` snapshots forward (a day in all, see "Storm views"), and `build.trend` compares with the one nearest an hour old. A failed
  read just means no trend markers for an hour.
- `area.nearbyCameras`: a route with no camera of its own borrows up to three within 20 miles of its
  line; the page says they are on other highways.
- `outlooks`: the hourly forecast for every route town. The forecast's town picker and the trip planner
  read it. The storm severity index is Wausau's only, so it hides for other towns.
- `src/trip.ts` plans a drive between any two route towns: shortest chain of strip legs (the routes meet
  at Wausau and Stevens Point), straight-line miles times 1.1, 58 mph. Roads are the current report;
  weather is the forecast hour each town is reached. Never present the roads as a forecast.
- Storm mode (`Briefing.tsx`): with a Winter Storm, Blizzard or Ice Storm Warning in coverage and no
  route in the link or picked this visit, the page opens on the worst-hit route and offers the reader's
  own back. From 5 to 9 a.m. the same slot gives a one-line report on the remembered route.
- A trip can go on the map ("Show this trip on the map"): `App` holds `tripView` (the stretch ids its
  legs drive over) and `RoadMap` lights those in place of the selected area until a route is picked.
  A trip link is `#trip=marshfield:green-bay` (`trip.tripFromHash`); a plain `#north` is still a route.
- `npm test` runs the vitest files in `src/`. The deploy workflow runs it before the build.
- Miles stay straight-line times 1.1: 511's stretch lengths were tried and overshoot (stretches run
  past a route's ends).
- `?card` renders a 1080 square summary for the newsroom to screenshot (`SocialCard.tsx`); not linked.
- Share button: copies or shares a link ending `#route`. Embedded, `embed.js` passes the article's
  address so the link is the article's, not the frame's.
- The fetch warns on a storm-index level not in `config.WSSI_LEVELS` and when 511 alerts arrive but
  none pass the region filter.

## Starting town

- The published data is centered on Wausau. A reader can pick any of the 23 route towns as their
  start ("Starting from", `localStorage` key `wpr-road-conditions:origin`). `src/origin.ts`
  (`withOrigin`) then re-cuts the data in the browser: the county and region cards stay, and each
  route card becomes a trip from that town to Wausau or a route's far end, built by `planTrip` and
  given an area id like `from:marshfield:green-bay` (also the link). Stretches, events, cameras,
  alerts and signs are re-tagged with those ids, so the map, strip, lists and hero map need no
  special case. The headline and the `?card` summary stay on the published (Wausau) data.
- A trip more than 1.35 times the straight line (`trip.MAX_DETOUR`) is not offered: the routes all
  meet at Wausau, so Marshfield to Wisconsin Rapids would be shown by way of Wausau. Routing over
  511's own stretch shapes was tried and rejected: they do not join into a network (gaps at
  junctions; joining by nearness invents turns), so it gave 56 miles for Wausau to Antigo.
- Connectors (`config.LINKS`, area group `link`): eleven direct roads between route towns
  (Marshfield to Wisconsin Rapids, Antigo to Rhinelander on US 45 and US 8, WIS 64 Medford to Antigo,
  and so on), all inside the ten counties. They are routes like any other in the JSON (strip,
  tagged stretches) but get no card and stay out of the headline, tally and hero map
  (`origin.withoutLinks`); only `planTrip` uses them. Their legs were checked against the stretch
  shapes of the Dec 15, 2026 pull, not against a keyed build: check the first run's strips.
  Not covered: Appleton to Green Bay (I-41) and Stevens Point or Waupaca to Green Bay, whose
  highways are outside the counties 511 data is kept for.
- A trip card's `via` is read from the stretches driven, in order, so it uses 511's highway names.
- Cards show a `RouteThumb`: the trip's real highway shapes in condition colors, ring at the start,
  dot at the end.
- A `reach` leg never takes a whole stretch by its midpoint: it takes the part inside its box, and
  when that is under 97% of the stretch the segment carries `parts[routeId]`, that part's shape.
  `types.shapeFor` picks it; the map, thumbnails and hero map light only that part. So a leg's box
  edge is where the route leaves the highway (US 10 at WIS 186, US 45 at Monico).
- From another town the banner's snow line and the forecast section use that town's own outlook
  (`outlooks[origin]`); "Wausau now" stays, since the airport is the only observation.
- Below 900px the cards are one per row (picture, name, condition); only the picked card opens fully.
  Two-across phone cards made a 2,300px column before the map.
- The embed's placeholder height is 5400 (`embed.txt`, `embed-test.html`), about the page's real
  desktop height, so the article does not jump when the frame reports its size.
- A trip that ends inside a stretch lights only the part driven: `planTrip` marks the span `kept`
  (its interval along the route's line) and `origin.clipLine` cuts the shape there.
- A card says "Partially covered the whole way" when 90% or more of its reported miles share the
  worst condition: 511's stretches run past a route's ends, so the miles could exceed the drive's.
- Storm and off-season states were rehearsed on Dec 15, 2026 with `scraper.rehearse`. Both passed;
  the storm found a card whose snow and trend lines overlapped. Run both again after layout changes.
- On phones the banner map is smaller (256px) and the trip planner's town-by-town steps sit behind
  "The drive, town by town" until the reader picks a trip or arrives by a trip link.
- From another town the headline is written from that town's trips ("the drive to Minocqua").
  Trip trends come from `history[].segments` (each stretch's condition rank per run) and
  `origin.tripTrend`, which mirrors `build.trend`; keep the two in step.

## Storm views (added Dec 16, 2026)

- Snow arrival grid (`SnowGrid.tsx`, under the forecast chart): towns north to south, one square an
  hour, shaded by forecast snowfall; a town's name picks it for the chart. Hidden when no town has snow.
- Replay (`src/replay.ts`, `Replay.tsx`, under the map legend): `history` now keeps a day. Every run for
  two hours (with `areas`, for trends), then one per half hour with stretches only
  (`config.HISTORY_*`), about 115 kB more raw. The strip charts the selected area's miles by
  condition; dragging or playing recolors the map's stretches (`RoadMap` holds `replayAt`) under an
  amber "Roads as of ..." banner. Hidden under two hours of history or when no road left normal.
- Counties under a Weather Service alert are washed red (warning) or amber (watch, advisory) on the
  map, from `alert.counties`; the legend names the tier.
- Trip planner: `trip.departures` runs the same drive for the next 24 departure hours (forecast
  weather only) and `turningPoint` words when snow arrives or clears; the strip's squares set the
  leaving hour. `trip.tripFlags` adds darkness, a freeze on the way, gusts of 35 mph and visibility
  under a mile. Never word either as a forecast of the roads.
- Snow reports (`snowReports`, optional source `snow`): Weather Service local storm reports from
  `mesonet.agron.iastate.edu/geojson/lsr.geojson?states=WI&hours=48` (keyless, verified Dec 16, 2026;
  the `wfo` parameter is ignored, `states` works). Kept: snow, 0.1 inch or more, within 0.3 degrees of
  the route towns' box, latest per place. On the verifying pull none were inside coverage, so the
  pins have only been seen with rehearsal data: check them after the first real snowfall.
- Storm impact layer: the browser loads one picture of the severity index for days 1 to 3
  (`wpc_wssi/MapServer/export`, layer 4) over a fixed box. Off by default; offered when Wausau's
  index or an alert is active. Legend colors were read from the service's own legend.
- Not added: forecast snow totals as a map layer. The Weather Service's image service
  (`digital.weather.gov/ndfd/wms`, layer `ndfd.conus.totalsnowamt`, needs a `vtit` time) draws, but
  publishes no legend (GetLegendGraphic answers 501), so the colors could not be labeled in inches.
- New analytics events: `replay_play`, `replay_scrub`, `forecast_town`.
- On phones the snow grid opens on the route's towns, the charted town and Wausau
  (`SnowGrid.shortList`), with "Show all 23 towns". The replay counts the trip's stretches while a
  trip is on the map. `conditions.when` says "midnight tonight" or "midnight Thursday night", never
  "midnight Thursday". The replay's miles are whole stretches, so a trip's could exceed its length:
  for a trip the replay says shares of the drive instead ("about half of the drive partially
  covered", `replay.frameWords`).
- A town with a snow report within 6 miles gets a line under its grid row ("5.7″ measured 2 hr ago",
  `SnowGrid.measuredNear`, the latest report). Seen with rehearsal data only.
- Snow report pins hang just under their point so one at a town sits below the town's plate. On
  phones the radar play button and the two-finger hint are lifted clear of the two-line map credit.

## Front page strip, recap, commutes, odds (added Dec 17, 2026)

- `?strip` (`StatusStrip.tsx`) is the report as one line for the front page or a sidebar: headline,
  routes by condition, a button. The whole strip is a link (`target="_top"`) to `?to=` when that is
  an https address on wausaupilotandreview.com, else to the tool's own page; anything else in `to`
  is ignored. It fills its frame (120px in `embed.txt`, Option C, iframe only), never shows the
  skeleton or an error, and tracks `strip_click`. Not yet pasted into WordPress.
- "The storm so far" (`src/recap.ts`, `StormRecap.tsx`, under the map): region-wide, from `history`:
  the worst run of the day, miles off normal now, and whether it is easing. Titled "The last day on
  the roads" without a storm warning or snow reports. Hidden when the replay would be (under two
  hours of history) or the worst was under 15 miles.
- `incidents` ({since, items}): every crash and unplanned closure first seen in the last day,
  carried forward from the last published run like `history` (`build.build_incidents`). `since` is
  how far back the list really reaches; the recap quotes it and shows no count under an hour.
- "The next commutes" (`src/commute.ts`, `Commute.tsx`): the next two weekday 7 a.m. and 5 p.m.
  hours for the route's towns (the worst of them), with new snow before then. Weather only, and the
  section says so. Nothing shows when no weekday drive time is inside the forecast (Friday night).
- `commute.weatherFlags` words blowing snow (gusts of 25 mph with snow, or 35 without), wind chill
  (-10 and -20) and visibility under a mile. The trip planner's flags use the same function.
- `snowOdds` ({fetched, towns}): the Weather Prediction Center's odds of at least 4, 8 and 12
  inches, per town and day, from `precip/wpc_prob_winter_precip/MapServer` (keyless, verified Dec
  17, 2026). The service gives three bands only (`outlook`: "Slight (10-39%)", "Moderate (40-69%)",
  "High (70-100%)"), so the page shows bands, never a low and high total. Days run 6 p.m. to 6 p.m.
  Central. Twelve small calls (three are the ice odds), made at most every three hours (`fetch.fetch_snow_odds`); in between
  the build carries the last copy, for up to twelve hours. On the verifying pull no polygon covered
  the region, so the box under the forecast chart has only been seen with rehearsal data.
- `stormOutlook` ({fetched, through, towns}; added Dec 22, 2026): the Weather Prediction Center's
  experimental Winter Storm Outlook, the chance each of the next four days (each ends 6 a.m.
  Central) that snow or freezing rain reaches Winter Storm Warning levels, from
  `experimental/rest/services/wpc_winter_storm_outlook/MapServer` (keyless; snow layers 1 to 4,
  freezing rain 7 to 10; contours at 10, 30, 50, 80 percent; `valid_time` like "12Z Wed Dec 23
  2026" is the day's end). Eight calls on the snow odds' clock (`fetch.fetch_storm_outlook`,
  optional source `wso`). It says "experimental"; a town inside no contour and with no snow
  odds gets one line, "No warning-level storm in sight".
  `through` is the end of the last day with a contour near the region, so it can fall short of
  four days. Seen with real snow contours on the verifying pull; freezing rain only in tests.
- The snow odds and the storm outlook share one box, "Storm odds for {town}" (`StormOdds` in
  `Outlook.tsx`), each under its own small heading.
- `forecasters` ({fetched, offices, towns}; added Dec 22, 2026): the "KEY MESSAGES" bullets from
  each Weather Service office's latest Area Forecast Discussion
  (`api.weather.gov/products/types/AFD/locations/{office}`, then the product's `productText`),
  for the four offices that forecast for the route towns (`config.FORECAST_OFFICES`: Green Bay,
  La Crosse for Thorp and Medford, the Twin Cities for Chippewa Falls, Milwaukee for Portage
  and Madison). `weather.key_messages` reads from the heading to the "&&". Read hourly, carried
  in between, dropped once a discussion is 18 hours old (optional source `afd`). The box
  ("What the forecasters are saying", `KeyMessages` in `Outlook.tsx`) follows the charted town
  and quotes the office verbatim; never reword it. All four offices had the section on the
  verifying pull.
- On phones the forecasters' box opens on its first message, with "Show all 4 messages".
- "What 511's road conditions mean" (a `<details>` under the map legend) gives each condition
  in a sentence (`conditions.CONDITION_MEANING`), shortened from 511 Wisconsin's help page
  (`511wi.gov/about/help`, which needs JavaScript to read). "Normal" there includes wet
  pavement and icy bridge decks; "partially" means up to half the road.
- The deploy job (fetch, build, publish) took 43 to 83 seconds across the runs of Dec 22, 2026,
  with every optional source in. A run can fail in GitHub's own Pages step ("No artifacts named
  github-pages"): that is theirs, and the next run publishes.
- Ice odds: the snow odds' service also gives the chance of more than a quarter inch of ice
  (layers 4, 9, 14; `odds.ice` beside "4", "8", "12"). No ice polygon was near the region on
  the verifying pull ("Less than 10 percent" only), so the band words are assumed to match the
  snow layers' ("Slight (10-39%)") and the chip has only been seen with rehearsal data.
- Pavement note (`src/pavement.ts`): 511's `surface` on stretches it calls Normal, when not
  "Dry" ("Damp" seen Dec 22, 2026; WisDOT also lists wet and wet near freezing). The route detail
  lists miles by reading; a card shows a line only for a reading that itself names freezing, ice,
  frost or slush. The page never infers ice. A freezing reading has not been seen in real data.
- "Snow on the ground" map layer: NOAA's daily snow analysis (`snow/NOHRSC_Snow_Analysis`, layer 3,
  inches), one picture over the same box as the storm impact layer. Off by default. Colors and
  steps are the service's legend; under 0.4 inch draws nothing.
- `?card` in a storm warning leads with the warning and adds "Snow measured so far"; it then shows
  three routes, not five, to fit the square.
- On a weekend the commute section becomes "The next drives": 9 a.m. and 3 p.m. Warnings both
  drives share are listed once under the cards. On phones the two cards stay side by side.
- On phones the recap opens as its sentence alone, with "Show the day's chart and figures".
- The strip shows a "Presented by" lockup beside the button when `sponsor.ts` is filled (a few words
  in the kicker on phones); `?strip&demo` previews it. The strip is one link, so the sponsor is not
  separately clickable there.
- The jump bar lists the recap ("Storm so far" or "Last day") and the commutes when they show.
- New analytics events: `strip_click`, `recap_open`.
- The recap says which day a past time was (`conditions.whenPast`: "9:31 p.m. yesterday").
- At 700px and wider a town's measured snow sits in a last "Measured" column of the snow grid
  (`--snowgrid-measured`); on phones the column has no width and the line runs under the row.
- `embed-test.html` shows the Option C strip above the main embed.
- Commutes follow the starting town: checked from Marshfield on Dec 17, 2026 (trip areas carry a
  strip, so the section needs no special case).

## Small card and newsletter picture (added Dec 22, 2026)

- `?mini` (`Mini.tsx`) is the banner in miniature on the page's dark green: headline, storm
  warning, routes by worst condition and the hero map (`Hub` with `plain`: nothing to click,
  hidden from screen readers). One link like the strip (`?to=`, `target="_top"`, event
  `mini_click`). It fills its frame: stacked under 520px wide, map beside the words from 520.
  Option D in `embed.txt` (480 tall in a sidebar, 320 in a wide row). Never shows the skeleton.
- `?mini&image` is the same card as a still (no link; "Roads as of 5:40 a.m. Wednesday").
  `scripts/newsletter-image.mjs` serves `dist` and has headless Chrome photograph it at 600 by
  340, twice over, into `dist/newsletter.png`; the deploy run does this after the build
  (`continue-on-error`). `public/newsletter.png` is the stand-in with no report
  (`--generic`, committed): the build copies it, the script replaces it only on success. So the
  newsletter's address always answers. The detail sentence gives way when three or more
  conditions are counted. The script on GitHub's runner has not been seen until the first run.
- An email service may keep its own copy of the picture; `embed.txt` tells the newsroom to add
  the date to the address in each issue. Not yet placed in a real newsletter.

## Basemap, forecast reading, motion (added Dec 17, 2026)

- The map is MapLibre GL alone (Leaflet was removed Dec 17, 2026): `RoadMap.tsx` makes one
  `maplibregl.Map` on OpenFreeMap's vector tiles (`tiles.openfreemap.org/styles/positron`, no key,
  no request limit). `basemapStyle.restyle` recolors the style to the page's paper, drops street
  names and leaves out the town names the page draws itself. If the style cannot be read the
  highways still draw on plain paper. Without WebGL the section shows a note instead of a map
  (not exercised in a real browser without WebGL).
- Highways, county outlines, radar and the two Weather Service pictures are map layers, inserted
  under the base map's first label layer so names and shields stay readable. Roads are one GeoJSON
  source (`roads`; `parts` for a route that leaves a stretch part-way) restyled by `setData` with
  `lit`/`previewed`/`color` properties; hover width is feature-state. `roads-hit` is a wide, nearly
  invisible line for hover and click.
- Towns, cameras, sensors, signs, snow reports and incidents are HTML markers (`Pin`), rebuilt
  when the data, layers, area or half-zoom step changes. Below zoom 11 cameras within 34px share
  a counted pin that zooms in when clicked. Pins are `role="button"` and keyboard operable.
- One popup and one hover tip exist; React fills them through portals (`popupBox`, `tipBox`). The
  popup has `closeOnClick: false` and is only `addTo`'d when closed: MapLibre closes an open popup
  on `addTo`, which used to cancel a popup opened by the same click.
- MapLibre puts its class on the element it draws in, so that element (`.map__gl`) sits inside
  the React-styled `.map`; restyling it from React strips `maplibregl-map` and pins spill out.
- Gestures: `cooperativeGestures` (two fingers, or Ctrl and the wheel) outside full screen, with
  MapLibre's own hint; the page's "two fingers" hint was removed. A locate button shows when not
  embedded (a frame on another site may not ask for location). Full screen shows a short color
  key on the map. The credits are folded behind their "i" by the stylesheet.
- Dropped in the move: the stretch-by-stretch "sweep" when a route is picked (the map flies to
  the route instead), and the credit lines for the storm impact and snow depth pictures, whose
  sources are now named in the legend.
- `public/basemap-style.json` is a copy of the OpenFreeMap style (Dec 17, 2026). The map asks the
  host first (five-second limit) and uses the copy if that fails, so only the tiles depend on the
  host. The copy names a versioned sprite path (`ofm_f384`); refresh it if shields go missing.
- Pins give way to each other (`declutter` in `RoadMap.tsx`): by `rank`, the lower of two that
  would overlap at the current half-zoom step waits for a closer zoom. Crash pins and the picked
  route's towns always show; cameras may sit against a town's plate.
- A lit stretch that changes color (replay, or a new report) keeps its old color on a `roads-fade`
  layer that fades out in 400 ms; radar loop frames cross-fade in 300 ms. "Travel Not Advised"
  stretches carry a white dash that walks along them (`roads-alert`, `DASHES`), still under
  reduced motion. "Reset view" shows once the reader moves the map: the map's own framing passes
  `{fit: true}` as event data and a resize `{keep: true}`, so `moveend` can tell them apart.
- In the hidden test pane the map's `load` waits for a drawn frame: take a screenshot first.
- The map's code is split (Dec 18, 2026): `RoadMap.tsx` keeps the component and its effects;
  `components/map/sources.ts` (addresses, radar frames, legend keys, layer list, alert tiers),
  `pins.ts` (`Pin`, `declutter`, town plates, `worldPx`), `layers.ts` (`addLayers`: every layer
  the map adds once), `parts.tsx` (`CameraPeek`, `RouteLinks`) and `usePinned.ts`.
- The map's code (about 300 kB compressed) loads only when the reader is within 900px of the map
  (`motion.useNear`), or at once for `?map` and a trip on the map. Until then the section shows
  its placeholder, which carries `#map-title` for the jump bar. The connection to the tile host
  is opened at the same moment. In a frame on another site the 900px margin is ignored.
- `restyle` shows highway shields from zoom 8 (the style starts them at 11 or 12), darker and a
  point larger.
- MapLibre labels every marker "Map marker": town plates are `aria-hidden`, and a pin's
  `aria-label` must contain its visible text (Lighthouse's label-content-name-mismatch).
- Lighthouse on the live page, phone profile, Dec 18, 2026 before these changes: performance 49
  (largest paint 6.4 s, blocking 1,670 ms), accessibility, best practices and SEO 100.
- CARTO's label-free tiles were rejected: since Sept. 2026 they need a registered key, and their
  terms count a site with advertising as commercial (1 million tiles a month free).
- Alerts carry `starts` (the Weather Service's `onset`, else `effective`). The forecast chart
  washes the hours an alert covers the charted town (`county.alertSpans`; the town's county comes
  from `county.countyAt` and the county outlines), red for a warning, amber otherwise.
- Pointing at the chart (or tapping, or the arrow keys when it has focus) reads that hour's
  figures in the line under it, in place of the key.
- Motion (`src/motion.ts`): the hero tally counts to its figures (`useCount`); the forecast chart
  and the recap chart draw when they come into view (`useSeen`, class `is-seen`). If the browser
  never reports on the element (a background tab), a 1.2 second guard shows the chart anyway.
  Everything is off under `prefers-reduced-motion`. Scroll-driven CSS animation was not used: the
  embedded frame never scrolls, so a view timeline would leave lower sections half faded.
- The dev server sometimes misses a file written twice in quick succession (a blank page with
  "useCount is not defined"): `touch` the file.

## Still to decide

- The page posts its height to the parent (`{source: "wpr-road-conditions", height}`); `public/embed.js`
  applies it. Not yet pasted into a real WordPress post.
- Analytics: confirm in GA4 (filter hostname `rowanflynnpilot.github.io`) that hits arrive before
  quoting numbers to a sponsor.
- On touch screens one finger scrolls the page and two move the map (MapLibre's
  `cooperativeGestures`). Still worth a check on a real phone.
- Sponsor: fill `src/sponsor.ts` once sold.

## Design system

WPR "Follow the Money" system: Fraunces display, Public Sans body, JetBrains Mono for data, cream
`#F6F2E9`, teal `#3A867C` as the subject accent, spruce `#16302C` for the hero. WPR flag on top
(seal + wordmark committed in `src/assets/`), thick-over-thin rule, footer with phone and provenance.
Cards mark themselves with a top border, never a side stripe.
Condition colors follow 511 Wisconsin's legend. Condition is always shown as text too, never color alone.

## First paint (added Dec 22, 2026)

- `index.html` starts the request for `conditions.json` itself (`window.__roads`), in a script at
  the top of the head: placed after the stylesheet it waited a second for it. `App.load` uses
  that response once and fetches normally after.
- `App` builds the page in three steps (`stage`): the banner, then the cards, map placeholder and
  route detail, then everything under them, each later step inside `startTransition`. A trip
  link (`#trip=`) gets it all at once.
- The lower sections (recap, commutes, trip planner, forecast, incidents, signs, cameras, footer)
  are separate files (`FILES` in `App.tsx`), all requested together once the data is in.
- The "Every reported stretch" table (up to 190 rows) is built only while its drawer is open.
- Fonts are served with the page (`@fontsource-variable/*`, imported in `main.tsx`; families are
  "Fraunces Variable" and so on). Google's stylesheet held up the first paint. Preloading the
  font files was tried and dropped: on a slow connection they delayed the script by 0.4 s. The
  headline therefore draws in Georgia and swaps (layout shift about 0.05).
- The Google Analytics script loads after the page's `load` event, when the browser is idle;
  events queue until then.
- On phones the map's placeholder is 720px tall, about the finished section without the replay.
- Measuring: Lighthouse's default simulation flattered local builds (96 locally, 72 live for the
  same code). Use `--throttling-method=devtools` and compare builds on one machine. That way,
  Dec 22: before this work first paint 2.1 s and largest paint 3.1 to 3.3 s; after, 2.4 s and
  3.1 to 3.2 s. No real gain locally, where there is no analytics or network distance; the
  script (94 kB) and the report (57 kB) are what the headline waits for. Check the live page.
- Live result, Dec 22 (default Lighthouse, three runs): 72 before, 88 to 93 after; largest paint
  5.0 s before, 3.2 s or less after. The gain was Google's font stylesheet and the analytics
  script, which a local test never loads.
- Not worth doing: splitting `history` out of `conditions.json`. Compressed it is 7 kB of 57;
  the highway shapes are 31 kB and the banner's map needs them.
- Headings fall back to Georgia shrunk to Fraunces's width (`Fraunces Fallback` 88%, `Fraunces
  Display Fallback` 75.5% for the headline; `@font-face` with `size-adjust`), so lines break
  the same before and after the swap. Android has no Georgia: two "Droid" faces do the same
  with Noto Serif (89% and 77%, measured against Noto Serif Bold on a desktop; whether
  Android's Chrome resolves `local("Noto Serif")` has not been seen on a real phone).
- Storm and off-season rehearsals were run again on Dec 22, 2026 after the three-step build:
  both passed. Off season, a card no longer says "No report" twice and the empty "Every
  reported stretch" drawer is gone.
- On phones the trip planner's leaving-hour squares are two rows of twelve (24 across were 12px
  wide, under the 24px target size).
- On phones the snow grid's rows are 24px tall for the same reason (a town's name is a button).
- An alert is never shown without its place (Dec 23, 2026, the publisher's note: the card said
  "Winter Storm Warning" while Marathon County had only an advisory). `Briefing.homeAlert` is
  Marathon County's own alert, which leads on the small card (amber unless it is a warning);
  `stormWhere` is the storm warning with every county it covers ("Chippewa, Clark and Taylor
  counties"), used by the small card, the briefing line and `?card`.
- Banner map (`Hub`), Dec 23, 2026: a town's dot sits on its highway when the two are within
  eight miles (`SNAP_MILES`; Madison's centre is six miles off the interstate). Stevens
  Point, where the US 10 route starts, is a named dot (`WAYPOINTS`); unlabeled it read as a
  stray mark. The faint dashed town-to-town lines were removed at the user's request.
- The Wisconsin Rapids route has a `reach` leg for US 10 west of Junction City: WIS 34 rides
  on US 10 there for four miles and 511 files that piece under US 10 alone. Checked against
  the published (thinned) shape, then confirmed on the first live run (6.56-mile stretch, 69% taken).
- Snow grid tooltip (`.snowtip`, Dec 23, 2026): one dark card for the whole grid, placed over the
  square under the pointer (or a tap; a tap outside or Escape closes it). It gives the hour, the
  town, that hour's snow, temperature, gusts of 20 mph or more, and how much of the town's total
  has fallen by then. It never grades the rate in words ("heavy"): the legend's steps are ours,
  not the Weather Service's. Hidden from screen readers, which have each row's sentence.

## Motion and tooltips (added Dec 23, 2026)

- Snow forecast player (`SnowPlay.tsx`, under the replay): a strip of the next 36 hours (bar
  height: share of the 23 towns with snow that hour; color: the hardest-hit town's rate). Play
  or drag sets `snowAt` in `RoadMap`, and each town's plate then counts the snow forecast to have
  fallen by that hour, colored by that hour's rate. The plates are changed in place (an effect
  declared after the one that makes the markers), not rebuilt. A teal banner on the map says
  "Snow forecast by ...": teal is the forecast, amber the roads' past. Starting one of the two
  players stops the other. Hidden when no town expects snow. Weather only; the roads stay as
  reported. On phones the player sits under the map, so the plates change out of sight above it.
- `src/snow.ts` holds the snowfall color steps (`SNOW_STEPS`, `snowStep`, `TRACE`, `ICE_COLOR`).
- One tooltip for every chart (`ChartTip.tsx`: `useTip`, `ChartTip`, `TipRow`; styles `.snowtip`):
  a dark card in a portal with `position: fixed`, so a scrolling or clipping parent cannot cut it.
  It closes on Escape, on a scroll, and on a tap outside an element marked `data-tips`. Used by
  the snow grid, the forecast chart (pointer, tap and arrow keys; its old readout line is now
  for screen readers only), the recap chart, the replay strip, the snow player and the trip
  planner's leaving-hour squares. Figures are numbers only: never a word like "heavy".
- Snow grid crosshair: the hour under the pointer shades its whole column and is named in the
  axis; the town's name and total go bold. There is no "now" line: the first column is now.
- Banner map: on first show the routes grow outward from the reader's town (an SVG clip circle
  with a SMIL `animate`, 1.5 s) and a slow ring pulses on the town. Neither runs for `plain`
  (the small card and the newsletter picture) or under reduced motion.
- New report while the page is open: `App.whatChanged` compares it with the one before. For two
  minutes the banner says "New report just in · 3 stretches changed" and a card whose worst
  condition changed carries "Just changed". From another starting town the trip cards do not
  get the chip (their ids are not the published ones). The page also refetches when the reader
  returns to the tab after a minute or more away.
- `src/assets/farCounties.ts`: outlines of the eight counties the long routes cross outside the
  ten (Brown, Chippewa, Columbia, Dane, Marquette, Outagamie, Waushara, Winnebago), from the
  same TIGERweb layer. Only the banner map draws them, faintly, clipped to its frame.
- New analytics events: `snow_play`, `snow_scrub`.
- Storm and off-season rehearsals were run again after these changes: both passed.
- The first script grew from about 94 kB to 99 kB compressed.
- Later the same day: the map holds the snow player's play state (`snowPlaying`), so on phones
  a "Play the snow forecast" button sits on the map itself and the teal banner carries Pause
  and Totals. `src/fresh.ts` (`whatChanged`, `changedAreas`, tested) names the most serious
  change in the banner ("I-39 in Marathon County: now partially covered · 1 more change"),
  marks trip cards from another starting town, and gives the map the changed stretches, which
  it outlines (`roads-flash`: a dark line either side, beating a few times, held for the two
  minutes). Card pictures draw the town-to-town line only when no stretch is reported. The
  banner map cuts a route's stretches off where they run on past its last town (within 20
  miles of it, measured along the way in from the town before): the nub past Madison. The
  outlying counties are drawn a little stronger on the small card and the newsletter picture.
- Dec 24: the snow clock is the map's (`RoadMap`, `STEP_MS`), not the strip's, so full screen
  plays too: its button shows at every width there, and on phones sits above the color key.
  The banner's new-report line is `FreshLine` in `Hero.tsx`: the lead change and "2 more
  changes" are buttons; the second opens the list (which holds the line past its two minutes,
  `freshHeld`), and any change frames that stretch on the map and opens its popup (`focus`
  prop; event `change_open`). Stretches of one highway in one county that changed the same way
  are one line ("... · 3 stretches"). Storm rehearsal run again after this: passed.

## Week ahead, power outages, snow-covered pavement (added Dec 23, 2026)

- `weekAhead` ({fetched, through, towns}): the Weather Prediction Center's probabilistic storm
  severity index, the chance in each of the next seven days (each ends 6 a.m. Central) of
  winter-storm impacts, from `outlooks/wpc_wssi_p/MapServer` (keyless). Layers kept
  (`config.WEEK_AHEAD_LAYERS`): overall minor 1, moderate 2, major 3; ice 21 and blowing snow 26
  at minor level. Each layer has 24-hour windows starting every six hours with contours from 5
  to 95 percent; the fetch asks for `validend LIKE '12Z%'` (one window a day; `validend` reads
  "12Z 2026/12/24"), names its fields (`outFields=*` answers 400), and a town takes the highest
  contour it sits in, 10 percent or more. Six calls on the snow odds' clock
  (`fetch.fetch_week_ahead`, optional source `week`), about four seconds in all. `through`
  comes from a distinct-values call, so quiet days still show as "<10%".
- It is the third part of the "Storm odds" box (`WeekAhead` in `Outlook.tsx`): seven columns,
  the bar and figure the chance of at least minor impacts, darker for moderate, with moderate,
  major, blowing snow and ice written under. "Minor", "moderate" and "major" are the Weather
  Service's scale; the note under the strip shortens its own definitions (winter, hazardous,
  dangerous or impossible driving). With nothing at 10 percent all week the box becomes one
  line, "No winter storm in sight". Checked with the real pull (Wausau 20 then 50 percent).
- `outages` ({fetched, utility, customers, counties, items}; null if unread): Wisconsin Public
  Service's own outage list, `wisconsinpublicservice.com/outagesummary/view/OutageEventJSON`
  (keyless, undocumented, read every run, optional source `outages`). Each outage has a point,
  cause, crew status, times as the utility words them, and `Slices` of customers by city and
  county; `build.build_outages` counts only slices in the ten counties. The restoration field
  is sometimes a sentence, not a time: the popup then prints it as its own line.
- Outages are black-and-yellow bolt pins on the map (layer "Power outages", on by default,
  offered only when there are any; ringed yellow from 100 customers). With 25 or more
  customers out (`OUTAGE_LEAST`) a line sits under the alerts (`Outages.tsx`), counted by
  county, with "Show on the map" (event `outages_map`). Always say "Wisconsin Public Service
  customers" and "the utility's own estimate": other utilities serve parts of the counties
  (Alliant, Xcel, co-ops, city utilities) and are not in it.
- Pavement: WisDOT said on Dec 16, 2026 that a stretch's surface now reads dry, wet, wet near
  freezing or snow-covered, so `pavement.ts` counts "snow" among the readings worth a line on
  a card. Still not seen in real data.
- The storm rehearsal invents a week ahead and four outages.
