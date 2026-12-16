"""Print what 511WI actually returns, to settle the assumptions in config.py.

Usage (from the repo root):  python -m scraper.probe
Requires WI511_KEY. Read-only: writes nothing.
"""
import json
import os
from collections import Counter

from . import polyline
from .build import build_signs
from .config import ROUTES, STOPS
from .fetch import NWS, WI511, get

# Everything the tool could plausibly show: central Wisconsin, generously.
REGION = (43.0, -91.6, 46.0, -87.9)


def _midpoint(segment: dict) -> tuple[float, float]:
    points = [p for line in segment["EncodedPolyline"] for p in polyline.decode(line)]
    return points[len(points) // 2]


def _in(point: tuple[float, float], bbox: tuple[float, float, float, float]) -> bool:
    south, west, north, east = bbox
    return south <= point[0] <= north and west <= point[1] <= east


def main() -> None:
    key = {"key": os.environ["WI511_KEY"], "format": "json"}
    winter = get(f"{WI511}/v3/get/winterroads", key)
    cameras = get(f"{WI511}/v2/get/cameras", key)
    events = get(f"{WI511}/v2/get/event", key)

    print(f"Winter segments: {len(winter)} statewide")
    print("EncodedPolyline type:", type(winter[0]["EncodedPolyline"]).__name__)
    print("Conditions statewide:", dict(Counter(s["Overall Condition"] for s in winter)))
    print("Surfaces statewide:", dict(Counter(s["RoadSurface"] for s in winter)))

    print("\n20 most common AreaName values, exactly as returned:")
    for name, count in Counter(s["AreaName"] for s in winter).most_common(20):
        print(f"  {name!r}: {count}")

    marathon = [s for s in winter if "marathon" in (s["AreaName"] or "").lower()]
    print(f"\nSegments whose AreaName mentions Marathon (any case): {len(marathon)}")
    for name, count in sorted(Counter(s["RoadwayName"] for s in marathon).items()):
        print(f"  {name!r}: {count}")
    if marathon:
        sample = dict(marathon[0], EncodedPolyline="(omitted)")
        print("Sample Marathon segment:", json.dumps(sample, indent=2))

    mids = [(s, _midpoint(s)) for s in winter]
    print("\nPer route: RoadwayName values of segments inside the route's box (count):")
    for route in ROUTES:
        names = Counter(s["RoadwayName"] for s, mid in mids if any(_in(mid, leg.bbox) for leg in route.legs))
        print(f"  {route.id} (config expects {[leg.roadways for leg in route.legs]}):")
        for name, count in sorted(names.items()):
            print(f"    {name!r}: {count}")

    region = [s for s, mid in mids if _in(mid, REGION)]
    print(f"\nAreaName values in central Wisconsin ({len(region)} segments):")
    for name, count in sorted(Counter(s["AreaName"] for s in region).items()):
        print(f"  {name!r}: {count}")

    print(f"\nCameras: {len(cameras)} statewide")
    print("Camera County values (sample):", sorted({str(c["County"]) for c in cameras})[:20])
    print("Camera roadway names statewide:", sorted({str(c["Roadway"]) for c in cameras}))

    print(f"\nEvents: {len(events)} statewide")
    print("Event types:", dict(Counter(e["EventType"] for e in events)))
    print("Events with no County:", sum(1 for e in events if e["County"] is None))
    print("Event County values (sample):", sorted({str(e["County"]) for e in events})[:20])
    print("Event directions:", dict(Counter(str(e["DirectionOfTravel"]) for e in events)))
    local = [e for e in events if e["County"] == "Marathon"]
    print(f"Marathon County events: {len(local)}")
    if local:
        print("Sample Marathon event:", json.dumps(local[0], indent=2))

    # Message signs feed the page (as an optional source). 511WI alerts and travel
    # times do not yet: these lines are here to decide whether they should.
    signs = get(f"{WI511}/v2/get/messagesigns", key)
    print(f"\nMessage signs: {len(signs)} statewide; sample:", json.dumps(signs[0], indent=2))
    covered = build_signs(signs)
    print(f"Signs in coverage with a message right now: {len(covered)}")
    for sign in covered:
        print(f"  {sign['name']!r} {sign['areas']}: {sign['pages']}")

    alerts = get(f"{WI511}/v2/get/alerts", key)
    print(f"\n511WI alerts: {len(alerts)}")
    print("Alert Regions values:", sorted({r for a in alerts for r in a["Regions"]}))
    for alert in alerts[:5]:
        print(f"  high={alert['HighImportance']} {alert['Regions']}: {alert['Message'][:140]!r}")

    times = get(f"{WI511}/v2/get/traveltimes", key)
    print(f"\nTravel times: {len(times)}; by Region:", dict(Counter(t["Region"] for t in times)))

    print("\nNWS forecast grid cells (config.py vs. api.weather.gov today):")
    for stop in STOPS:
        props = get(f"{NWS}/points/{stop.lat},{stop.lon}")["properties"]
        actual = f"{props['gridId']}/{props['gridX']},{props['gridY']}"
        print(f"  {stop.name}: {stop.grid}" + ("" if actual == stop.grid else f"  <-- NOW {actual}, update config.py"))


if __name__ == "__main__":
    main()
