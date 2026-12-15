"""Turn raw 511WI + NWS responses into the JSON the front end reads.

Pure functions only: no network, no files. Anything unexpected raises.

Every segment, event, camera and alert carries `areas`: the ids of the cards
it belongs to ("county" for Marathon County, plus any matching routes).
Items that belong to no area are dropped.
"""
from . import polyline, roads
from .config import (
    AREAS,
    CONDITIONS,
    COUNTY_SAME,
    EVENT_TYPES,
    HOME_COUNTY,
    HOME_ID,
    NO_REPORT,
    ROUTES,
    WINTER_ALERTS,
)


def _in_bbox(lat: float, lon: float, bbox: tuple[float, float, float, float]) -> bool:
    south, west, north, east = bbox
    return south <= lat <= north and west <= lon <= east


def _area_ids(roadway: str, lat: float, lon: float, county: str | None) -> list[str]:
    home = [HOME_ID] if county == HOME_COUNTY else []
    names = roads.tokens(roadway)
    return home + [
        r.id for r in ROUTES if names.intersection(r.roadways) and _in_bbox(lat, lon, r.bbox)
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
            "location": item["LocationDescription"],
            "condition": condition,
            "surface": item["RoadSurface"],
            "areas": areas,
            "miles": round(sum(polyline.miles(line) for line in lines), 2),
            "updated": item["LastUpdated"],
            "lines": lines,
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


def build_cameras(raw: list[dict]) -> list[dict]:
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


def build(winter: list[dict], events: list[dict], cameras: list[dict], nws: dict, now: int) -> dict:
    segments = build_segments(winter)
    built_events = build_events(events)
    alerts = build_alerts(nws)
    return {
        "generatedAt": now,
        "areas": [
            _summarize(aid, label, via, segments, built_events, alerts)
            for aid, label, via, _ in AREAS
        ],
        "segments": segments,
        "events": built_events,
        "cameras": build_cameras(cameras),
        "alerts": alerts,
    }
