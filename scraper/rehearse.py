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
from .config import AREAS, PUBLISHED_URL, ROUTES, STOPS, WAUSAU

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


def _storm_past(segments: list[dict], areas: list[dict], now: int) -> list[dict]:
    """Ten hours of invented snapshots: the roads go bad from the west, a step every 90 minutes,
    and an hour ago every area was still better than now (so each card reads "worse")."""
    if not segments:
        return []
    lon = {seg["id"]: seg["lines"][0][0][1] for seg in segments}
    west, east = min(lon.values()), max(lon.values())
    final = B._segment_snapshot(segments)
    past = []
    for age in range(10 * 3600, 0, -1800):
        ranks = {}
        for seg in segments:
            onset = 3.0 + 5.0 * (east - lon[seg["id"]]) / ((east - west) or 1)  # hours ago it first turned
            since = onset - age / 3600
            ranks[str(seg["id"])] = final[str(seg["id"])] if final[str(seg["id"])] < 1 or since >= 3 else max(0, min(final[str(seg["id"])], int(since / 1.5) + (since > 0)))
        past.append({"t": now - age, "areas": {area["id"]: [0, 0.0] for area in areas} if age <= 7200 else {}, "segments": ranks})
    return past


def rehearse(data: dict, mode: str, now: int) -> dict:
    """The published data, changed into a storm or an off-season pull as of `now`."""
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}, not {mode!r}")
    data = json.loads(json.dumps(data))  # a copy: the caller's data is left alone
    storm = mode == "storm"
    shift = now - data["generatedAt"]
    nearby = {area["id"]: area.get("nearbyCameras", []) for area in data["areas"]}

    # The storm comes in from the west and drops more in the north, so towns differ.
    where = {stop.name: stop for stop in STOPS}
    west, east = min(s.lon for s in STOPS), max(s.lon for s in STOPS)
    south, north = min(s.lat for s in STOPS), max(s.lat for s in STOPS)
    for name, hours in (data.get("outlooks") or {}).items():
        stop = where.get(name, WAUSAU)
        begins = 1 + round((stop.lon - west) / (east - west) * 9)
        strength = 0.25 + 0.4 * (stop.lat - south) / (north - south)
        for index, hour in enumerate(hours):
            hour["t"] += shift
            if storm and begins <= index <= begins + 18:  # eighteen hours of snow, heaviest in the middle
                hour.update(snow=round(strength * math.sin((index - begins) / 18 * math.pi) + 0.03, 2), pop=90, wx="snow", gust=34, vis=0.8)
            elif storm and index > begins + 18:  # then it clears off cold and windy
                hour.update(temp=4, feels=-18, gust=28, wind=17)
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
        # Crashes and closures through the storm so far, and the odds of a heavy snow by town.
        highways = ("US-51", "WI-29", "I-39", "WI-52", "US-45", "WI-17", "US-10")
        data["incidents"] = {"since": now - 10 * 3600, "items": [
            {"id": 900000 + n, "t": now - 9 * 3600 + n * 2400, "kind": "closure" if n % 5 == 4 else "crash", "roadway": highways[n % len(highways)], "county": "Marathon"}
            for n in range(13)
        ]}
        evening = now - now % 86400
        data["snowOdds"] = {"fetched": now, "towns": {
            stop.name: [
                {"start": evening, "end": evening + 86400, "odds": {"4": "high", "8": "moderate" if stop.lat > 44.9 else "slight", **({"12": "slight"} if stop.lat > 45.4 else {})}},
                {"start": evening + 86400, "end": evening + 2 * 86400, "odds": {"4": "slight"}},
            ]
            for stop in STOPS
        }}
        data["forecasters"] = {"fetched": now, "towns": {stop.name: "GRB" for stop in STOPS}, "offices": {"GRB": {
            "name": "Green Bay", "issued": now - 2 * 3600, "items": [
                "Heavy snow continues through tonight with storm totals of 8 to 12 inches along and north of Highway 29. Travel will be very difficult to impossible at times.",
                "Northwest winds gusting 35 to 40 mph will produce considerable blowing and drifting snow into Wednesday, especially in open areas.",
                "Much colder air follows the storm, with wind chills of 15 to 25 below zero Thursday morning.",
            ],
        }}}
        for days in data["snowOdds"]["towns"].values():
            days[0]["odds"]["ice"] = "slight"
        morning = evening + 12 * 3600
        data["stormOutlook"] = {"fetched": now, "through": morning + 4 * 86400, "towns": {
            stop.name: [
                {"start": morning - 86400, "end": morning, "snow": 80 if stop.lat > 44.9 else 50},
                {"start": morning, "end": morning + 86400, "snow": 30, **({"ice": 10} if stop.lat < 44.6 else {})},
                {"start": morning + 2 * 86400, "end": morning + 3 * 86400, "snow": 10},
            ]
            for stop in STOPS
        }}
        # The week ahead: this storm, a quiet stretch, then a second system on day six.
        data["weekAhead"] = {"fetched": now, "through": morning + 6 * 86400, "towns": {
            stop.name: [
                {"start": morning - 86400, "end": morning, "minor": 95, "moderate": 70 if stop.lat > 44.9 else 40, "major": 20, "blowing": 50},
                {"start": morning, "end": morning + 86400, "minor": 60, "moderate": 20, "blowing": 30, **({"ice": 10} if stop.lat < 44.6 else {})},
                {"start": morning + 4 * 86400, "end": morning + 5 * 86400, "minor": 30},
                {"start": morning + 5 * 86400, "end": morning + 6 * 86400, "minor": 40, "moderate": 10},
            ]
            for stop in STOPS
        }}
        # Power out here and there, most of it where the snow is heaviest.
        outs = [
            {"lat": 44.97, "lon": -89.66, "customers": 1840, "county": "Marathon", "places": ["Wausau", "Rib Mountain"], "cause": "Tree contact with wire",
             "crew": "Working on it", "since": "Dec 23, 4:12 p.m.", "restore": "Dec 23, 11:30 p.m."},
            {"lat": 45.19, "lon": -89.70, "customers": 612, "county": "Lincoln", "places": ["Merrill"], "cause": "Weather",
             "crew": "On the way", "since": "Dec 23, 5:40 p.m.", "restore": "Dec 24, 2:00 a.m."},
            {"lat": 45.64, "lon": -89.41, "customers": 233, "county": "Oneida", "places": ["Rhinelander", "Pelican"], "cause": "Not yet determined",
             "crew": "Assigned", "since": "Dec 23, 6:05 p.m.", "restore": ""},
            {"lat": 44.89, "lon": -89.62, "customers": 9, "county": "Marathon", "places": ["Schofield"], "cause": "Equipment problem",
             "crew": "Working on it", "since": "Dec 23, 6:31 p.m.", "restore": "Dec 23, 9:00 p.m."},
        ]
        data["outages"] = {"fetched": now, "utility": "Wisconsin Public Service", "customers": sum(o["customers"] for o in outs),
                           "counties": {"Marathon": 1849, "Lincoln": 612, "Oneida": 233}, "items": outs}
        # Spotter reports so far: more to the west, where the snow began.
        data["snowReports"] = sorted(
            (
                {"lat": round(stop.lat + 0.04, 2), "lon": round(stop.lon - 0.05, 2), "at": now - 1800 - 600 * index,
                 "inches": round(max(0.4, 5.5 + (-89.6 - stop.lon) * 2.2), 1),
                 "place": f"2 NW {stop.name}", "county": "", "source": ("Trained Spotter", "CoCoRaHS", "Public")[index % 3]}
                for index, stop in enumerate(STOPS) if index % 2 == 0
            ),
            key=lambda report: -report["inches"],
        )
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
    history = B.build_history({"history": _storm_past(data["segments"], areas, now)}, areas, now, data["segments"]) if storm else []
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
