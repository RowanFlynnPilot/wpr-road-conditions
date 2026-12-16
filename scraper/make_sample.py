"""Write public/data/conditions.json from invented sample data (development only).

Usage (from the repo root):  python -m scraper.make_sample
"""
import json
import time

from . import sample
from .build import build
from .fetch import OUTPUT


def main() -> None:
    now = int(time.time())
    first = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=now, extras=sample.EXTRAS)
    # Pretend an hour ago was a little different, so the sample shows both trend markers.
    earlier = {area["id"]: [None, 0.0] for area in first["areas"]}
    for area_id, (rank, miles) in first["history"][-1]["areas"].items():
        earlier[area_id] = [rank, miles]
    earlier["north"] = [1, 12.0]   # was only partially covered: now worse
    earlier["south"] = [2, 40.0]   # was completely covered: now better
    previous = {"history": [{"t": now - 3600, "areas": earlier}]}
    data = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=now, extras={**sample.EXTRAS, "previous": previous})
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote SAMPLE data to {OUTPUT}. Do not deploy this file.")


if __name__ == "__main__":
    main()
