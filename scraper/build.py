"""Turn raw 511WI + NWS responses into the JSON the front end reads.

Pure functions only: no network, no files. Anything unexpected raises.

Every segment, event, camera and alert carries `areas`: the ids of the cards
it belongs to ("county" for Marathon County, plus any matching routes).
Items that belong to no area are dropped.

The 511WI winter roads, events and cameras and the NWS alerts are required.
Everything in `extras` (forecasts, the Wausau observation, roadside sensors,
message signs, storm severity) is optional: a missing key produces null or an
empty list and the page hides that piece.
"""
import re
import statistics
from datetime import datetime, timedelta, timezone

from . import geo, polyline, roads, schedule, weather
from .config import (
    SNOW_REPORT_LIMIT,
    SNOW_REPORT_MARGIN_DEGREES,
    SNOW_REPORT_SECONDS,
    HISTORY_COARSE_SECONDS,
    HISTORY_FULL_SECONDS,
    HISTORY_SECONDS,
    SNOW_ODDS_BANDS,
    SNOW_ODDS_KEEP_SECONDS,
    OUTAGE_MAX,
    OUTAGE_UTILITY,
    WEEK_AHEAD_LEAST,
    FORECAST_OFFICES,
    KEY_MESSAGES_KEEP_SECONDS,
    KEY_MESSAGES_MAX,
    NEARBY_CAMERA_COUNT,
    NEARBY_CAMERA_MILES,
    TREND_MIN_MILES,
    TREND_SECONDS,
    TREND_WINDOW,
    AREA_GROUP,
    AREAS,
    CONDITIONS,
    COUNTY_SAME,
    EVENT_TYPES,
    HOME_COUNTY,
    HOME_ID,
    NO_REPORT,
    OUTLOOK_HOURS,
    PART_MAX_SHARE,
    REGION_BBOX,
    REGION_COUNTIES,
    REGION_ID,
    ROUTES,
    RWIS_MAX_AGE_SECONDS,
    SHAPE_TOLERANCE_DEGREES,
    RWIS_MAX_DEGREES_FROM_MEDIAN,
    RWIS_MAX_MILES_OFF_ROUTE,
    ALERT_REGIONS,
    SIGN_FILLER,
    TRAVEL_TIME_MAX_AGE_SECONDS,
    STOP_WINDOW_HOURS,
    STOPS,
    WAUSAU,
    WINTER_ALERTS,
    Leg,
    Route,
)


def _in_bbox(lat: float, lon: float, bbox: tuple[float, float, float, float]) -> bool:
    south, west, north, east = bbox
    return south <= lat <= north and west <= lon <= east


def _on_leg(leg: Leg, names: frozenset[str], lat: float, lon: float, county: str | None) -> bool:
    if not names.intersection(leg.roadways) or not _in_bbox(lat, lon, leg.bbox):
        return False
    # Cameras and some events come without a county; the box alone decides those.
    return not leg.counties or not county or county in leg.counties


def _in_region(lat: float, lon: float, county: str | None) -> bool:
    return county in REGION_COUNTIES if county else _in_bbox(lat, lon, REGION_BBOX)


def _area_ids(roadway: str, lat: float, lon: float, county: str | None, stretch: bool = False) -> list[str]:
    """`stretch`: placing a whole stretch of highway by its midpoint. A `reach` leg never
    takes one that way; it takes the part inside its box (see build_segments)."""
    home = [HOME_ID] if county == HOME_COUNTY else []
    region = [REGION_ID] if _in_region(lat, lon, county) else []
    names = roads.tokens(roadway)
    return home + region + [
        r.id for r in ROUTES
        if any(_on_leg(leg, names, lat, lon, county) for leg in r.legs if not (stretch and leg.reach))
    ]


def _lines(encoded: list[str]) -> list[list[polyline.Point]]:
    # The docs say string; the API returns a list of strings (confirmed Dec 15, 2026).
    if not isinstance(encoded, list) or not all(isinstance(e, str) for e in encoded):
        raise TypeError(f"Unexpected EncodedPolyline shape: {type(encoded).__name__}")
    return [polyline.decode(e) for e in encoded if e]


def _runs_inside(line: list[polyline.Point], bbox) -> list[list[polyline.Point]]:
    """The consecutive runs of a line's points that sit inside a box."""
    runs, run = [], []
    for lat, lon in line:
        if _in_bbox(lat, lon, bbox):
            run.append((lat, lon))
        elif run:
            runs.append(run)
            run = []
    if run:
        runs.append(run)
    return runs


def build_segments(raw: list[dict], unknown: list[str] | None = None) -> list[dict]:
    """`unknown` collects values 511WI sent that config.py does not list. They no
    longer fail the run: the page keeps publishing and the fetch logs a warning."""
    unknown = [] if unknown is None else unknown
    segments = []
    for item in raw:
        condition = item["Overall Condition"]
        if condition not in CONDITIONS and condition != NO_REPORT:
            # Never guess how bad a word we have not seen is: show it as no report.
            unknown.append(f"winter road condition {condition!r}")
            condition = NO_REPORT
        lines = _lines(item["EncodedPolyline"])
        if not lines:
            continue
        points = [p for line in lines for p in line]
        mid_lat, mid_lon = points[len(points) // 2]
        # AreaName is a single county in title case, e.g. "Marathon".
        areas = _area_ids(item["RoadwayName"], mid_lat, mid_lon, item["AreaName"], stretch=True)
        total = sum(polyline.miles(line) for line in lines)
        # Routes that take only the part of this stretch inside a `reach` leg: id -> share of its miles.
        share, inside_points, parts = {}, {}, {}
        names = roads.tokens(item["RoadwayName"])
        for route in ROUTES:
            if route.id in areas:
                continue
            for leg in route.legs:
                if not leg.reach or not names.intersection(leg.roadways):
                    continue
                if leg.counties and item["AreaName"] not in leg.counties:
                    continue
                runs = [run for line in lines for run in _runs_inside(line, leg.bbox)]
                inside = sum(polyline.miles(run) for run in runs)
                if inside > 0.25 and total:
                    share[route.id] = round(inside / total, 3)
                    inside_points[route.id] = [p for run in runs for p in run]
                    # The page draws only this part when the route is picked. All but the whole stretch: no need.
                    if share[route.id] < PART_MAX_SHARE:
                        parts[route.id] = [
                            polyline.simplify(run, SHAPE_TOLERANCE_DEGREES) for run in runs if len(run) > 1
                        ]
                    break
        areas = areas + list(share)
        if not areas:
            continue
        segments.append({
            "id": item["Id"],
            "roadway": item["RoadwayName"],
            "county": item["AreaName"],
            "location": item["LocationDescription"],
            "condition": condition,
            "surface": item["RoadSurface"],
            "areas": areas,
            "share": share,
            "parts": parts,
            # For the strips only, taken from the full shape; build() removes it.
            "_inside": inside_points,
            # Measured on the full shape; only what the map draws is thinned.
            "miles": round(total, 2),
            "updated": item["LastUpdated"],
            "lines": [polyline.simplify(line, SHAPE_TOLERANCE_DEGREES) for line in lines],
        })
    return segments


def build_events(raw: list[dict], now: int, unknown: list[str] | None = None) -> list[dict]:
    unknown = [] if unknown is None else unknown
    events = []
    for item in raw:
        if item["EventType"] not in EVENT_TYPES:
            # Kept under its own name; the page labels it "Incident".
            unknown.append(f"event type {item['EventType']!r}")
        lat, lon = item["Latitude"], item["Longitude"]
        areas = _area_ids(item["RoadwayName"], lat, lon, item["County"])
        if not areas:
            continue
        events.append({
            "id": item["ID"],
            "type": item["EventType"],
            "roadway": item["RoadwayName"],
            "description": item["Description"],
            "county": item["County"],
            "fullClosure": item["IsFullClosure"],
            # WZDx is the work-zone feed: scheduled roadwork, often overnight-only.
            "planned": item["Organization"] == "WZDx",
            # For scheduled work: the hours it is in effect now or next, when the text gives them.
            "window": schedule.window(item["Description"], now) if item["Organization"] == "WZDx" else None,
            "lat": lat,
            "lon": lon,
            "areas": areas,
            "updated": item["LastUpdated"],
        })
    return events


STREAM_URL = re.compile(r"https://[a-z0-9-]+\.dot\.wi\.gov/[A-Za-z0-9/_-]+\.m3u8")


def build_streams(sites: list[dict]) -> dict[str, str]:
    """Live video address for each camera still, keyed by the still's own address
    (".../map/Cctv/937"). Only WisDOT's own HTTPS streams that need no sign-in."""
    streams = {}
    for site in sites:
        for image in site["images"]:
            url = image["videoUrl"]
            if not url or image["videoDisabled"] or image["isVideoAuthRequired"] or image["disabled"] or image["blocked"]:
                continue
            if image["videoType"] != "application/x-mpegURL":
                continue
            if not STREAM_URL.fullmatch(url):
                continue
            streams[image["imageUrl"].rsplit("/", 1)[-1]] = url
    return streams


def build_cameras(raw: list[dict], streams: dict[str, str] | None = None) -> list[dict]:
    streams = streams or {}
    cameras = []
    for item in raw:
        lat, lon = item["Latitude"], item["Longitude"]
        areas = _area_ids(item["Roadway"], lat, lon, item["County"])
        if not areas:
            continue
        views = [v for v in item["Views"] if v["Status"] == "Enabled"]
        if not views:
            continue
        cameras.append({
            "id": item["Id"],
            "roadway": item["Roadway"],
            "location": item["Location"],
            "lat": lat,
            "lon": lon,
            "areas": areas,
            "imageUrl": views[0]["Url"],
            "videoUrl": streams.get(views[0]["Url"].rsplit("/", 1)[-1]),
        })
    return cameras


def build_alerts(raw: dict) -> list[dict]:
    alerts = []
    for feature in raw["features"]:
        props = feature["properties"]
        if props["event"] not in WINTER_ALERTS:
            continue
        same = set(props["geocode"]["SAME"])
        counties = sorted(name for name, code in COUNTY_SAME.items() if code in same)
        if not counties:
            continue
        alerts.append({
            "id": props["id"],
            "event": props["event"],
            "headline": props["headline"],
            "severity": props["severity"],
            "counties": counties,
            "areas": [aid for aid, _, _, area_counties in AREAS if set(area_counties) & set(counties)],
            # A watch or warning is often issued hours before it takes effect.
            "starts": props.get("onset") or props.get("effective"),
            "ends": props["ends"] or props["expires"],
            "instruction": props["instruction"],
        })
    return alerts


def _in_effect(event: dict, now: int) -> bool:
    return bool(event["window"]) and event["window"]["start"] <= now < event["window"]["end"]


def _summarize(area_id: str, label: str, via: str, segments, events, alerts, now: int) -> dict:
    # No segments is what the off season looks like (and a 511WI road-name change):
    # the area reads "No Report" and the rest of the page carries on.
    mine = [s for s in segments if area_id in s["areas"]]
    miles = {c: 0.0 for c in (*CONDITIONS, NO_REPORT)}
    for seg in mine:
        miles[seg["condition"]] += seg["miles"] * seg["share"].get(area_id, 1)
    reported = [c for c in CONDITIONS if miles[c] > 0]
    my_events = [e for e in events if area_id in e["areas"]]
    return {
        "id": area_id,
        "group": AREA_GROUP[area_id],
        "label": label,
        "via": via,
        "worst": reported[-1] if reported else NO_REPORT,
        "miles": {c: round(m, 1) for c, m in miles.items()},
        "updated": max((s["updated"] for s in mine), default=None),
        "closureCount": sum(1 for e in my_events if e["fullClosure"] and not e["planned"]),
        # Scheduled full closures: the ones whose posted hours include this moment, and the rest.
        "closedNowCount": sum(1 for e in my_events if e["fullClosure"] and e["planned"] and _in_effect(e, now)),
        "scheduledClosureCount": sum(
            1 for e in my_events if e["fullClosure"] and e["planned"] and not _in_effect(e, now)
        ),
        "incidentCount": sum(
            1 for e in my_events if e["type"] == "accidentsAndIncidents" and not e["fullClosure"]
        ),
        "alertCount": sum(1 for a in alerts if area_id in a["areas"]),
    }


def build_forecasts(grids: dict[str, dict], now: int) -> dict[str, list[dict]]:
    """Hourly forecast per stop name, for the stops whose grid cell was fetched."""
    return {
        stop.name: weather.build_hours(grids[stop.grid], now, OUTLOOK_HOURS, stop.lat, stop.lon)
        for stop in STOPS
        if stop.grid in grids
    }


def build_strip(route: Route, segments, events, cameras, forecasts) -> dict:
    """The route as a straight line from 0 (first stop) to 1 (last): condition
    spans, town ticks with their 24-hour forecast, and event and camera marks."""
    path = [(stop.lat, stop.lon) for stop in route.stops]
    total = geo.length(path)
    at = lambda lat, lon: round(geo.locate((lat, lon), path)[0] / total, 4)

    spans = []
    for seg in segments:
        if route.id not in seg["areas"]:
            continue
        points = seg["_inside"].get(route.id) or [p for line in seg["lines"] for p in line]
        along = [at(lat, lon) for lat, lon in points]
        spans.append({"id": seg["id"], "from": min(along), "to": max(along), "condition": seg["condition"]})
    stops = []
    for index, stop in enumerate(route.stops):
        hours = forecasts.get(stop.name)
        stops.append({
            "name": stop.name,
            "lat": stop.lat,
            "lon": stop.lon,
            "at": round(geo.length(path[: index + 1]) / total, 4) if index else 0.0,
            "forecast": weather.summarize_stop(hours[:STOP_WINDOW_HOURS]) if hours else None,
        })
    marks = [
        {"kind": kind, "id": item["id"], "at": at(item["lat"], item["lon"])}
        for kind, items in (("event", events), ("camera", cameras))
        for item in items
        if route.id in item["areas"]
    ]
    return {"stops": stops, "spans": sorted(spans, key=lambda s: s["from"]), "marks": marks}


def build_stations(raw: dict, now: int) -> list[dict]:
    """Roadside weather sensors in Marathon County or within a few miles of a route."""
    stations = []
    for item in raw["data"]:
        observed = int(datetime.fromisoformat(item["utc_valid"].replace("Z", "+00:00")).timestamp())
        if item["tmpf"] is None or now - observed > RWIS_MAX_AGE_SECONDS:
            continue
        # IEM pads some names ("... WI US WIDOT") and leaves others as bare ids ("WIDOT_169").
        name = item["name"].strip().removesuffix("WI US WIDOT").strip()
        if name.startswith("WIDOT_"):
            continue
        point = (item["lat"], item["lon"])
        areas = [HOME_ID] if item["county"] == HOME_COUNTY else []
        if _in_region(point[0], point[1], item["county"]):
            areas.append(REGION_ID)
        for route in ROUTES:
            path = [(stop.lat, stop.lon) for stop in route.stops]
            if geo.locate(point, path)[1] <= RWIS_MAX_MILES_OFF_ROUTE:
                areas.append(route.id)
        if not areas:
            continue
        stations.append({
            "id": item["station"],
            "name": name,
            "lat": round(point[0], 5),
            "lon": round(point[1], 5),
            "temp": round(item["tmpf"]),
            "surface": item["scond0"],
            "vis": item["vsby"],
            "areas": areas,
            "observed": observed,
        })
    if len(stations) >= 3:
        middle = statistics.median(s["temp"] for s in stations)
        stations = [s for s in stations if abs(s["temp"] - middle) <= RWIS_MAX_DEGREES_FROM_MEDIAN]
    return stations


def build_signs(raw: list[dict]) -> list[dict]:
    """Overhead message signs that are showing something other than filler right now."""
    signs = []
    for item in raw:
        pages = [
            [" ".join(line.split()) for line in message.splitlines() if line.strip()]
            for message in item["Messages"]
            if message and message.strip() != "NO_MESSAGE"
        ]
        pages = [page for page in pages if page and " ".join(page) not in SIGN_FILLER]
        if not pages:
            continue
        lat, lon = item["Latitude"], item["Longitude"]
        areas = _area_ids(item["Roadway"], lat, lon, item.get("County"))
        if not areas:
            continue
        signs.append({
            "id": item["Id"],
            "name": item["Name"],
            "roadway": item["Roadway"],
            "direction": item["DirectionOfTravel"],
            "pages": pages,
            "lat": lat,
            "lon": lon,
            "areas": areas,
            "updated": item["LastUpdated"],
        })
    return signs


def build_travel_times(raw: list[dict], now: int) -> list[dict]:
    """Current drive times on the links 511WI measures in Marathon County."""
    times = []
    for item in raw:
        if item["county"] != HOME_COUNTY or not item["travelTime"]:
            continue
        updated = int(
            datetime.strptime(item["lastUpdated"], "%m/%d/%y, %I:%M %p").replace(tzinfo=schedule.CENTRAL).timestamp()
        )
        if now - updated > TRAVEL_TIME_MAX_AGE_SECONDS:
            continue
        times.append({
            "id": item["DT_RowId"],
            "name": " ".join(item["routeName"].split()),
            "miles": float(item["distance"]),
            "minutes": int(item["travelTime"]),
            "usual": int(item["travelTimeNominal"]),
            "delay": int(item["delay"] or 0),
            "updated": updated,
        })
    return sorted(times, key=lambda t: (-t["delay"], t["name"]))


NOTICE_COUNTIES = frozenset(county.lower() for county in REGION_COUNTIES)


def build_notices(raw: list[dict]) -> list[dict]:
    """511WI's own alerts for this part of the state (or for all of it)."""
    notices = []
    for item in raw:
        regions = [str(r) for r in item["Regions"] or []]
        ours = any(r.strip().lower() in NOTICE_COUNTIES for r in regions)
        if regions and not ours and not any(want in r.lower() for r in regions for want in ALERT_REGIONS):
            continue
        message = " ".join(str(item["Message"]).split())
        if message:
            notices.append({"message": message, "important": bool(item["HighImportance"])})
    return notices


def build_snow_reports(raw: dict, now: int) -> list[dict]:
    """Measured snowfall near the routes: spotter, observer and public reports to the Weather
    Service. One per place (the latest), deepest first."""
    south = min(s.lat for s in STOPS) - SNOW_REPORT_MARGIN_DEGREES
    north = max(s.lat for s in STOPS) + SNOW_REPORT_MARGIN_DEGREES
    west = min(s.lon for s in STOPS) - SNOW_REPORT_MARGIN_DEGREES
    east = max(s.lon for s in STOPS) + SNOW_REPORT_MARGIN_DEGREES
    latest: dict[tuple[float, float], dict] = {}
    for feature in raw["features"]:
        item = feature["properties"]
        if item["type"] != "S" or item["unit"] != "Inch" or item["magf"] is None:
            continue
        lat, lon, inches = float(item["lat"]), float(item["lon"]), float(item["magf"])
        at = int(datetime.fromisoformat(item["valid"].replace("Z", "+00:00")).timestamp())
        if inches < 0.1 or not (south <= lat <= north and west <= lon <= east):
            continue
        if not 0 <= now - at <= SNOW_REPORT_SECONDS:
            continue
        key = (round(lat, 2), round(lon, 2))
        if key not in latest or at > latest[key]["at"]:
            latest[key] = {
                "lat": lat, "lon": lon, "inches": round(inches, 1), "at": at,
                "place": " ".join(str(item["city"]).split()),
                "county": str(item["county"] or ""),
                "source": str(item["source"] or ""),
            }
    reports = sorted(latest.values(), key=lambda r: (-r["inches"], -r["at"]))
    return reports[:SNOW_REPORT_LIMIT]


def build_incidents(previous: dict | None, events: list[dict], now: int) -> dict:
    """Every crash and unplanned closure seen in the last day, for the page's recap. Nothing is
    stored: the list is carried forward from the last published run. `since` is how far back the
    list really reaches, so the page never claims a full day it did not watch."""
    log = (previous or {}).get("incidents") or {}
    floor = now - HISTORY_SECONDS
    seen = {item["id"]: item for item in log.get("items", []) if int(item["t"]) >= floor}
    for event in events:
        urgent = not event["planned"] and (event["fullClosure"] or event["type"] == "accidentsAndIncidents")
        if urgent and event["id"] not in seen:
            seen[event["id"]] = {
                "id": event["id"], "t": now, "kind": "closure" if event["fullClosure"] else "crash",
                "roadway": event["roadway"], "county": event["county"],
            }
    return {"since": max(int(log.get("since", now)), floor), "items": sorted(seen.values(), key=lambda item: item["t"])}


def build_forecasters(raw: dict | None, previous: dict | None, now: int) -> dict | None:
    """What each forecast office is saying: the key messages of its latest discussion, with the
    office each town belongs to. This run's, or the last run's carried forward; an office whose
    discussion is old or has no key messages is left out, and with none left the answer is None."""
    kept = (previous or {}).get("forecasters")
    if not raw:
        if not kept or now - int(kept.get("fetched", 0)) > KEY_MESSAGES_KEEP_SECONDS:
            return None
        offices = kept.get("offices", {})
        fetched = int(kept["fetched"])
    else:
        offices = {}
        for office, product in raw.items():
            items = weather.key_messages(str(product.get("text") or ""), KEY_MESSAGES_MAX)
            if items and office in FORECAST_OFFICES:
                offices[office] = {"name": FORECAST_OFFICES[office], "issued": int(datetime.fromisoformat(str(product["issued"])).timestamp()), "items": items}
        fetched = now
    offices = {office: entry for office, entry in offices.items() if now - int(entry["issued"]) <= KEY_MESSAGES_KEEP_SECONDS}
    if not offices:
        return None
    towns = {stop.name: stop.grid.split("/")[0] for stop in STOPS if stop.grid.split("/")[0] in offices}
    return {"fetched": fetched, "offices": offices, "towns": towns}


def build_storm_outlook(raw: dict | None, previous: dict | None, now: int) -> dict | None:
    """This run's four-day storm outlook, or the last run's carried forward, like the snow odds."""
    if raw:
        return {"fetched": now, **weather.build_storm_outlook(raw, STOPS)}
    kept = (previous or {}).get("stormOutlook")
    if kept and now - int(kept.get("fetched", 0)) <= SNOW_ODDS_KEEP_SECONDS:
        return kept
    return None


def build_week_ahead(raw: dict | None, previous: dict | None, now: int) -> dict | None:
    """This run's seven-day storm-impact odds, or the last run's carried forward, like the snow odds."""
    if raw:
        return {"fetched": now, **weather.build_week_ahead(raw, STOPS, WEEK_AHEAD_LEAST)}
    kept = (previous or {}).get("weekAhead")
    if kept and now - int(kept.get("fetched", 0)) <= SNOW_ODDS_KEEP_SECONDS:
        return kept
    return None


def build_outages(raw: list[dict], now: int) -> dict:
    """Power outages in the ten counties, from one utility's own outage map. An outage is a
    point with the customers out by city and county (`Slices`); only the part inside the
    counties is counted. Times stay as the utility words them ("Dec 23, 10:00 p.m.").
    Biggest first."""
    region = {county.lower(): county for county in REGION_COUNTIES}
    counties: dict[str, int] = {}
    items = []
    for event in raw:
        slices = [s for s in event.get("Slices") or [] if str(s.get("County") or "").strip().lower() in region and int(s.get("AffectedCusts") or 0) > 0]
        if not slices or event.get("Latitude") is None or event.get("Longitude") is None:
            continue
        slices.sort(key=lambda s: -int(s["AffectedCusts"]))
        for s in slices:
            county = region[str(s["County"]).strip().lower()]
            counties[county] = counties.get(county, 0) + int(s["AffectedCusts"])
        places = list(dict.fromkeys(str(s.get("City") or "").strip().title() for s in slices if str(s.get("City") or "").strip()))
        items.append({
            "lat": round(float(event["Latitude"]), 4),
            "lon": round(float(event["Longitude"]), 4),
            "customers": sum(int(s["AffectedCusts"]) for s in slices),
            "county": region[str(slices[0]["County"]).strip().lower()],
            "places": places[:3],
            "cause": " ".join(str(event.get("Cause") or "").split()),
            "crew": " ".join(str(event.get("CrewStatus") or "").split()),
            "since": " ".join(str(event.get("OffTime") or "").split()),
            "restore": " ".join(str(event.get("ETR") or "").split()),
        })
    items.sort(key=lambda item: -item["customers"])
    return {
        "fetched": now,
        "utility": OUTAGE_UTILITY,
        "customers": sum(counties.values()),
        "counties": dict(sorted(counties.items(), key=lambda pair: -pair[1])),
        "items": items[:OUTAGE_MAX],
    }


def build_snow_odds(raw: dict | None, previous: dict | None, now: int) -> dict | None:
    """This run's odds of a heavy snow, or the last run's carried forward: the fetch only asks
    every few hours. None once what we have is too old to show."""
    if raw:
        return {"fetched": now, "towns": weather.build_snow_odds(raw, STOPS, SNOW_ODDS_BANDS)}
    kept = (previous or {}).get("snowOdds")
    if kept and now - int(kept.get("fetched", 0)) <= SNOW_ODDS_KEEP_SECONDS:
        return kept
    return None


def _segment_snapshot(segments: list[dict]) -> dict[str, int]:
    """Each stretch's condition as its place in CONDITIONS (-1 with no report), so the page
    can tell worse from better for a trip that is not one of the areas."""
    return {
        str(seg["id"]): CONDITIONS.index(seg["condition"]) if seg["condition"] in CONDITIONS else -1
        for seg in segments
    }


def _snapshot(areas: list[dict]) -> dict[str, list]:
    """What a later run needs to tell worse from better: for each area, how bad its
    worst condition is (None with no report) and how many miles are not normal."""
    return {
        area["id"]: [
            CONDITIONS.index(area["worst"]) if area["worst"] in CONDITIONS else None,
            round(sum(area["miles"][c] for c in CONDITIONS[1:]), 1),
        ]
        for area in areas
    }


def build_history(previous: dict | None, areas: list[dict], now: int, segments: list[dict] | None = None) -> list[dict]:
    """The last day of snapshots, oldest first, ending with this run's. Every run of the last
    two hours is kept whole (the trend markers compare areas); older ones are thinned to one per
    half hour and keep only each stretch's condition, which is what the page's replay draws.
    `previous` is the last published conditions.json (None on a first run)."""
    past = []
    slots = set()
    for entry in sorted((previous or {}).get("history", []), key=lambda e: int(e["t"])):
        age = now - int(entry["t"])
        if not 0 < age <= HISTORY_SECONDS:
            continue
        recent = age <= HISTORY_FULL_SECONDS
        if not recent:
            slot = int(entry["t"]) // HISTORY_COARSE_SECONDS
            if slot in slots or not entry.get("segments"):
                continue
            slots.add(slot)
        past.append({
            "t": int(entry["t"]),
            "areas": dict(entry["areas"]) if recent else {},
            **({"segments": dict(entry["segments"])} if entry.get("segments") else {}),
        })
    latest = {"t": now, "areas": _snapshot(areas)}
    if segments:
        latest["segments"] = _segment_snapshot(segments)
    return [*past, latest]


def trend(history: list[dict], area_id: str, now: int) -> str | None:
    """"worse" or "better" against the snapshot nearest an hour ago; None when
    nothing much changed, or there is no snapshot of about that age."""
    youngest, oldest = TREND_WINDOW
    aged = [e for e in history[:-1] if youngest <= now - e["t"] <= oldest and area_id in e["areas"]]
    if not aged:
        return None
    then = min(aged, key=lambda e: abs(now - e["t"] - TREND_SECONDS))["areas"][area_id]
    current = history[-1]["areas"][area_id]
    if then[0] is None or current[0] is None:
        return None
    if current[0] != then[0]:
        return "worse" if current[0] > then[0] else "better"
    change = current[1] - then[1]
    if abs(change) < max(TREND_MIN_MILES, 0.25 * max(current[1], then[1])):
        return None
    return "worse" if change > 0 else "better"


def nearby_cameras(route: Route, cameras: list[dict]) -> list[int]:
    """For a route with no camera of its own: the nearest few, by distance from its
    line, so the page has something to show. Empty when the route has cameras."""
    if any(route.id in camera["areas"] for camera in cameras):
        return []
    path = [(stop.lat, stop.lon) for stop in route.stops]
    near = sorted(
        (geo.locate((camera["lat"], camera["lon"]), path)[1], camera["id"]) for camera in cameras
    )
    return [cid for miles, cid in near if miles <= NEARBY_CAMERA_MILES][:NEARBY_CAMERA_COUNT]


def _sun(now: int) -> dict:
    local = datetime.fromtimestamp(now, timezone.utc) - timedelta(hours=6)
    rise, sset = weather.sun_times(local, WAUSAU.lat, WAUSAU.lon)
    return {"rise": rise, "set": sset}


def build(
    winter: list[dict],
    events: list[dict],
    cameras: list[dict],
    nws: dict | None,
    now: int,
    extras: dict | None = None,
) -> dict:
    extras = extras or {}
    unknown: list[str] = []
    segments = build_segments(winter, unknown)
    built_events = build_events(events, now, unknown)
    built_cameras = build_cameras(cameras, build_streams(extras["streams"]) if extras.get("streams") else None)
    # The Weather Service being down must not stop the road report: no alerts, and the page says so.
    alerts = build_alerts(nws) if nws else []
    forecasts = build_forecasts(extras.get("grids") or {}, now)
    strips = {
        route.id: build_strip(route, segments, built_events, built_cameras, forecasts)
        for route in ROUTES
    }
    for seg in segments:
        del seg["_inside"]
    observation = extras.get("observation")
    areas = [
        {**_summarize(aid, label, via, segments, built_events, alerts, now), "strip": strips.get(aid)}
        for aid, label, via, _ in AREAS
    ]
    history = build_history(extras.get("previous"), areas, now, segments)
    borrowed = {route.id: nearby_cameras(route, built_cameras) for route in ROUTES}
    for area in areas:
        area["trend"] = trend(history, area["id"], now)
        area["nearbyCameras"] = borrowed.get(area["id"], [])
    return {
        "generatedAt": now,
        # False out of season, when 511WI reports no winter road conditions at all.
        "inSeason": len(segments) > 0,
        # Values 511WI sent that config.py does not know, for the run log.
        "unknown": sorted(set(unknown)),
        "areas": areas,
        "history": history,
        "segments": segments,
        "events": built_events,
        "cameras": built_cameras,
        "alerts": alerts,
        "alertsAvailable": nws is not None,
        "current": weather.build_current(observation) if observation else None,
        "outlook": forecasts.get(WAUSAU.name),
        # The same hourly forecast for every town a route stops at: the forecast's
        # town picker and the trip planner read these.
        "outlooks": forecasts,
        "sun": _sun(now),
        "impact": weather.build_impact(extras["wssi"]) if extras.get("wssi") else [],
        "stations": build_stations(extras["rwis"], now) if extras.get("rwis") else [],
        "signs": build_signs(extras["signs"]) if extras.get("signs") else [],
        "travelTimes": build_travel_times(extras["travel"], now) if extras.get("travel") else [],
        "notices": build_notices(extras["notices"]) if extras.get("notices") else [],
        "snowReports": build_snow_reports(extras["snow"], now) if extras.get("snow") else [],
        "incidents": build_incidents(extras.get("previous"), built_events, now),
        "snowOdds": build_snow_odds(extras.get("odds"), extras.get("previous"), now),
        "stormOutlook": build_storm_outlook(extras.get("wso"), extras.get("previous"), now),
        "weekAhead": build_week_ahead(extras.get("week"), extras.get("previous"), now),
        # None when the utility could not be read (the page then says nothing); an empty list is "none out".
        "outages": build_outages(extras["outages"], now) if extras.get("outages") is not None else None,
        "forecasters": build_forecasters(extras.get("afd"), extras.get("previous"), now),
    }
