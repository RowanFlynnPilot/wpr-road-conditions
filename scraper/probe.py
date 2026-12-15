"""Print what 511WI actually returns, to settle the assumptions in config.py.

Usage (from the repo root):  python -m scraper.probe
Requires WI511_KEY. Read-only: writes nothing.
"""
import json
import os
from collections import Counter

from . import polyline
from .config import ROUTES
from .fetch import WI511, get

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
        names = Counter(s["RoadwayName"] for s, mid in mids if _in(mid, route.bbox))
        print(f"  {route.id} (config expects {route.roadways}):")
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


if __name__ == "__main__":
    main()
