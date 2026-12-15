"""Write public/data/conditions.json from invented sample data (development only).

Usage (from the repo root):  python -m scraper.make_sample
"""
import json
import time

from . import sample
from .build import build
from .fetch import OUTPUT


def main() -> None:
    data = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=int(time.time()), extras=sample.EXTRAS)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote SAMPLE data to {OUTPUT}. Do not deploy this file.")


if __name__ == "__main__":
    main()
