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

from . import geo, polyline, roads, weather
from .config import (
    AREA_GROUP,
    AREAS,
    CONDITIONS,
    COUNTY_SAME,
    EVENT_TYPES,
    HOME_COUNTY,
    HOME_ID,
    NO_REPORT,
    OUTLOOK_HOURS,
    REGION_BBOX,
    REGION_COUNTIES,
    REGION_ID,
    ROUTES,
    RWIS_MAX_AGE_SECONDS,
    SHAPE_TOLERANCE_DEGREES,
    RWIS_MAX_DEGREES_FROM_MEDIAN,
    RWIS_MAX_MILES_OFF_ROUTE,
    SIGN_FILLER,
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


def _area_ids(roadway: str, lat: float, lon: float, county: str | None) -> list[str]:
    home = [HOME_ID] if county == HOME_COUNTY else []
    region = [REGION_ID] if _in_region(lat, lon, county) else []
    names = roads.tokens(roadway)
    return home + region + [
        r.id for r in ROUTES if any(_on_leg(leg, names, lat, lon, county) for leg in r.legs)
    ]


def _lines(encoded: list[str]) -> list[list[polyline.Point]]:
    # The docs say string; the API returns a list of strings (confirmed Dec 15, 2026).
    if not isinstance(encoded, list) or not all(isinstance(e, str) for e in encoded):
        raise TypeError(f"Unexpected EncodedPolyline shape: {type(encoded).__name__}")
    return [polyline.decode(e) for e in encoded if e]


def build_segments(raw: list[dict]) -> list[dict]:
    segments = []
    for item in raw:
        condition = item["Overall Condition"]
        if condition not in CONDITIONS and condition != NO_REPORT:
            raise ValueError(f"Unknown winter road condition: {condition!r}")
        lines = _lines(item["EncodedPolyline"])
        if not lines:
            continue
        points = [p for line in lines for p in line]
        mid_lat, mid_lon = points[len(points) // 2]
        # AreaName is a single county in title case, e.g. "Marathon".
        areas = _area_ids(item["RoadwayName"], mid_lat, mid_lon, item["AreaName"])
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
            # Measured on the full shape; only what the map draws is thinned.
            "miles": round(sum(polyline.miles(line) for line in lines), 2),
            "updated": item["LastUpdated"],
            "lines": [polyline.simplify(line, SHAPE_TOLERANCE_DEGREES) for line in lines],
        })
    return segments


def build_events(raw: list[dict]) -> list[dict]:
    events = []
    for item in raw:
        if item["EventType"] not in EVENT_TYPES:
            raise ValueError(f"Unknown 511WI event type: {item['EventType']!r}")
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
            "ends": props["ends"] or props["expires"],
            "instruction": props["instruction"],
        })
    return alerts


def _summarize(area_id: str, label: str, via: str, segments, events, alerts) -> dict:
    mine = [s for s in segments if area_id in s["areas"]]
    if not mine:
        raise ValueError(
            f"Area {area_id!r} matched no winter road segments. "
            "Run `python -m scraper.probe` and check config.py against 511WI RoadwayName values."
        )
    miles = {c: 0.0 for c in (*CONDITIONS, NO_REPORT)}
    for seg in mine:
        miles[seg["condition"]] += seg["miles"]
    reported = [c for c in CONDITIONS if miles[c] > 0]
    my_events = [e for e in events if area_id in e["areas"]]
    return {
        "id": area_id,
        "group": AREA_GROUP[area_id],
        "label": label,
        "via": via,
        "worst": reported[-1] if reported else NO_REPORT,
        "miles": {c: round(m, 1) for c, m in miles.items()},
        "updated": max(s["updated"] for s in mine),
        "closureCount": sum(1 for e in my_events if e["fullClosure"] and not e["planned"]),
        "scheduledClosureCount": sum(1 for e in my_events if e["fullClosure"] and e["planned"]),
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
        along = [at(lat, lon) for line in seg["lines"] for lat, lon in line]
        spans.append({"id": seg["id"], "from": min(along), "to": max(along), "condition": seg["condition"]})
    stops = []
    for index, stop in enumerate(route.stops):
        hours = forecasts.get(stop.name)
        stops.append({
            "name": stop.name,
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


def _sun(now: int) -> dict:
    local = datetime.fromtimestamp(now, timezone.utc) - timedelta(hours=6)
    rise, sset = weather.sun_times(local, WAUSAU.lat, WAUSAU.lon)
    return {"rise": rise, "set": sset}


def build(
    winter: list[dict],
    events: list[dict],
    cameras: list[dict],
    nws: dict,
    now: int,
    extras: dict | None = None,
) -> dict:
    extras = extras or {}
    segments = build_segments(winter)
    built_events = build_events(events)
    built_cameras = build_cameras(cameras, build_streams(extras["streams"]) if extras.get("streams") else None)
    alerts = build_alerts(nws)
    forecasts = build_forecasts(extras.get("grids") or {}, now)
    strips = {
        route.id: build_strip(route, segments, built_events, built_cameras, forecasts)
        for route in ROUTES
    }
    observation = extras.get("observation")
    return {
        "generatedAt": now,
        "areas": [
            {**_summarize(aid, label, via, segments, built_events, alerts), "strip": strips.get(aid)}
            for aid, label, via, _ in AREAS
        ],
        "segments": segments,
        "events": built_events,
        "cameras": built_cameras,
        "alerts": alerts,
        "current": weather.build_current(observation) if observation else None,
        "outlook": forecasts.get(WAUSAU.name),
        "sun": _sun(now),
        "impact": weather.build_impact(extras["wssi"]) if extras.get("wssi") else [],
        "stations": build_stations(extras["rwis"], now) if extras.get("rwis") else [],
        "signs": build_signs(extras["signs"]) if extras.get("signs") else [],
    }
