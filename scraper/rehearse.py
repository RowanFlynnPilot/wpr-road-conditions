"""Rehearse a state the page rarely sees, using the live pull as the starting point.

Usage (from the repo root; no key needed):
    python -m scraper.rehearse storm       # warning, crashes, a closure, all worse than an hour ago
    python -m scraper.rehearse offseason   # 511 reporting no winter conditions at all

It reads the published conditions.json, changes it, and writes public/data/conditions.json
for `npm run dev`. The result is INVENTED. Never deploy it. `python -m scraper.fetch` or
`python -m scraper.make_sample` puts ordinary data back.
"""
import json
import math
import sys
import time

from . import build as B
from . import roads
from .config import AREAS, PUBLISHED_URL, ROUTES, WAUSAU

MODES = ("storm", "offseason")

# Invented events, placed on a connector route each so their marks get exercised too.
_EVENTS = [
    {"ID": 990001, "RoadwayName": "WI-64", "DirectionOfTravel": "E", "County": "Lincoln",
     "Description": "Crash on WIS 64 eastbound east of Merrill. Right lane blocked.",
     "Latitude": 45.19, "Longitude": -89.42, "EventType": "accidentsAndIncidents", "IsFullClosure": False},
    {"ID": 990002, "RoadwayName": "US-8", "DirectionOfTravel": "Unknown", "County": "Oneida",
     "Description": "US 8 closed in both directions west of Rhinelander because of a jackknifed semi.",
     "Latitude": 45.60, "Longitude": -89.55, "EventType": "closures", "IsFullClosure": True},
    {"ID": 990003, "RoadwayName": "WI-13", "DirectionOfTravel": "N", "County": "Wood",
     "Description": "Vehicle in the ditch on WIS 13 north of Marshfield.",
     "Latitude": 44.75, "Longitude": -90.19, "EventType": "accidentsAndIncidents", "IsFullClosure": False},
]


def _storm_condition(roadway: str, county: str) -> str | None:
    """Worst in the north, easing to the south and east; None leaves the stretch as reported."""
    if county in ("Lincoln", "Oneida") and any(road in roadway for road in ("US-51", "WI-17", "US-8")):
        return "Travel Not Advised"
    if county in ("Lincoln", "Oneida", "Langlade"):
        return "Completely Covered"
    if county in ("Marathon", "Taylor"):
        return "Completely Covered" if "US-51" in roadway or "WI-64" in roadway else "Partially Covered"
    if county in ("Clark", "Wood", "Shawano"):
        return "Partially Covered"
    return None


def rehearse(data: dict, mode: str, now: int) -> dict:
    """The published data, changed into a storm or an off-season pull as of `now`."""
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}, not {mode!r}")
    data = json.loads(json.dumps(data))  # a copy: the caller's data is left alone
    storm = mode == "storm"
    shift = now - data["generatedAt"]
    nearby = {area["id"]: area.get("nearbyCameras", []) for area in data["areas"]}

    for hours in (data.get("outlooks") or {}).values():
        for index, hour in enumerate(hours):
            hour["t"] += shift
            if storm and 2 <= index <= 20:  # eighteen hours of snow, heaviest in the middle
                hour.update(snow=round(0.45 * math.sin((index - 2) / 18 * math.pi) + 0.05, 2), pop=90, wx="snow", gust=34, vis=0.8)
    data["outlook"] = (data.get("outlooks") or {}).get(WAUSAU.name)

    if storm:
        for segment in data["segments"]:
            segment["condition"] = _storm_condition(segment["roadway"], segment["county"]) or segment["condition"]
        ends = time.strftime("%Y-%m-%dT06:00:00-06:00", time.localtime(now + 86400))
        data["alerts"] = B.build_alerts({"features": [{"properties": {
            "id": "rehearsal.1", "event": "Winter Storm Warning", "severity": "Severe",
            "headline": "Winter Storm Warning until 6 a.m. tomorrow", "areaDesc": "Lincoln; Oneida; Marathon; Langlade",
            "geocode": {"SAME": ["055069", "055085", "055073", "055067"]}, "ends": ends, "expires": ends,
            "instruction": "Travel could be very difficult to impossible.",
        }}]})
        data["events"] += B.build_events([{**event, "Organization": "ERS", "LastUpdated": now - 300} for event in _EVENTS], now)
        data["impact"] = [{"day": 1, "level": "MODERATE"}, {"day": 2, "level": "MINOR"}]
        data["notices"] = [{"message": "Winter storm: WisDOT advises against travel in north central Wisconsin tonight.", "important": True}]
    else:
        data["segments"] = []

    # Strips and summaries are rebuilt the way build.build does, from the changed stretches.
    for segment in data["segments"]:
        names = roads.tokens(segment["roadway"])
        lines = [[tuple(point) for point in line] for line in segment["lines"]]
        segment["_inside"] = {}
        for route in ROUTES:
            if route.id not in segment.get("share", {}):
                continue
            for leg in route.legs:
                runs = [run for line in lines for run in B._runs_inside(line, leg.bbox)] if leg.reach and names & set(leg.roadways) else []
                if runs:
                    segment["_inside"][route.id] = [point for run in runs for point in run]
                    break
    strips = {
        route.id: B.build_strip(route, data["segments"], data["events"], data["cameras"], data.get("outlooks") or {})
        for route in ROUTES
    }
    for segment in data["segments"]:
        del segment["_inside"]
    areas = [
        {**B._summarize(area_id, label, via, data["segments"], data["events"], data["alerts"], now), "strip": strips.get(area_id)}
        for area_id, label, via, _ in AREAS
    ]
    # A storm arrived within the hour: an hour ago every road was normal.
    calm = {"t": now - 3600, "areas": {area["id"]: [0, 0.0] for area in areas}, "segments": {str(s["id"]): 0 for s in data["segments"]}}
    history = B.build_history({"history": [calm]}, areas, now, data["segments"]) if storm else []
    for area in areas:
        area["trend"] = B.trend(history, area["id"], now) if history else None
        area["nearbyCameras"] = nearby.get(area["id"], [])
    return {**data, "generatedAt": now, "inSeason": storm, "areas": areas, "history": history, "sun": B._sun(now)}


def main() -> None:
    from .fetch import OUTPUT, get  # here, so importing this module needs no network library

    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode not in MODES:
        raise SystemExit(f"Usage: python -m scraper.rehearse {'|'.join(MODES)}")
    now = int(time.time())
    data = rehearse(get(PUBLISHED_URL, {"t": now}), mode, now)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    worst = {area["id"]: area["worst"] for area in data["areas"][:6]}
    print(f"Wrote an INVENTED {mode} to {OUTPUT}. Do not deploy this file.\n{worst}")


if __name__ == "__main__":
    main()
