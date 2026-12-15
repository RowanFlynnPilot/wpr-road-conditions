"""Fetch 511WI + NWS data and write public/data/conditions.json.

Usage (from the repo root):  python -m scraper.fetch
Requires the WI511_KEY environment variable. Any failure exits non-zero.
"""
import json
import os
import time
from pathlib import Path

import requests

from .build import build

OUTPUT = Path(__file__).resolve().parent.parent / "public" / "data" / "conditions.json"
WI511 = "https://511wi.gov/api"
NWS_ALERTS = "https://api.weather.gov/alerts/active?area=WI"
USER_AGENT = "wpr-road-conditions (Wausau Pilot & Review, editor@wausaupilotandreview.com)"
TIMEOUT = 30


def get(url: str, params: dict | None = None):
    response = requests.get(url, params=params, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT)
    response.raise_for_status()
    return response.json()


def main() -> None:
    key = {"key": os.environ["WI511_KEY"], "format": "json"}
    data = build(
        winter=get(f"{WI511}/v3/get/winterroads", key),
        events=get(f"{WI511}/v2/get/event", key),
        cameras=get(f"{WI511}/v2/get/cameras", key),
        nws=get(NWS_ALERTS),
        now=int(time.time()),
    )
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {OUTPUT}: {len(data['segments'])} segments, {len(data['events'])} events, "
        f"{len(data['cameras'])} cameras, {len(data['alerts'])} alerts"
    )


if __name__ == "__main__":
    main()
