"""Fetch 511WI + NWS data and write public/data/conditions.json.

Usage (from the repo root):  python -m scraper.fetch
Requires the WI511_KEY environment variable. A failure in a required source
(511WI roads, events, cameras) exits non-zero. Everything else (NWS alerts,
forecasts, observation, roadside sensors, message signs, storm severity, camera
video streams, travel times, 511WI alerts) is logged and left out.
"""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

from .build import build
from .config import FORECAST_OFFICES, KEY_MESSAGES_REFRESH_SECONDS, PUBLISHED_URL, STORM_OUTLOOK_LAYERS, SNOW_ODDS_LAYERS, WEEK_AHEAD_LAYERS, SNOW_ODDS_REFRESH_SECONDS, STOPS, WAUSAU, WSSI_LAYERS, WSSI_LEVELS

OUTPUT = Path(__file__).resolve().parent.parent / "public" / "data" / "conditions.json"
WI511 = "https://511wi.gov/api"
NWS = "https://api.weather.gov"
NWS_ALERTS = f"{NWS}/alerts/active?area=WI"
USER_AGENT = "wpr-road-conditions (Wausau Pilot & Review, editor@wausaupilotandreview.com)"
TIMEOUT = 30


IEM_RWIS = "https://mesonet.agron.iastate.edu/api/1/currents.json?network=WI_RWIS"
IEM_LSR = "https://mesonet.agron.iastate.edu/geojson/lsr.geojson"
WSSI = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/wpc_wssi/MapServer"


def get(url: str, params: dict | None = None):
    response = requests.get(url, params=params, headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT)
    response.raise_for_status()
    return response.json()


# 511WI's own camera list page reads this. The keyed API gives each camera's still;
# only this listing gives its live video address. Undocumented, hence optional.
CAMERA_LIST = "https://511wi.gov/List/GetData/Cameras"
CAMERA_LIST_PAGE = 100  # the endpoint caps a page at 100 whatever is asked for


# The same kind of listing behind 511WI's travel-times page: no key, undocumented.
TRAVEL_LIST = "https://511wi.gov/List/GetData/TravelTimes"


def fetch_list(url: str) -> list[dict]:
    rows = []
    for start in range(0, 20 * CAMERA_LIST_PAGE, CAMERA_LIST_PAGE):
        query = {"columns": [{"data": None, "name": ""}], "order": [], "start": start,
                 "length": CAMERA_LIST_PAGE, "search": {"value": ""}}
        page = get(url, {"query": json.dumps(query), "lang": "en"})["data"]
        rows += page
        if len(page) < CAMERA_LIST_PAGE:
            break
    return rows


def fetch_streams() -> list[dict]:
    return fetch_list(CAMERA_LIST)


def optional(name: str, fetch):
    """Run one optional fetch. A failure is logged and the page goes without that
    piece; it never stops the road data from publishing. One retry, because
    api.weather.gov returns the odd 5xx."""
    for attempt in (1, 2):
        try:
            return fetch()
        except Exception as error:  # noqa: BLE001 - any failure means "leave it out"
            if attempt == 2:
                print(f"::warning::Optional source {name} failed: {error!r}")
            else:
                time.sleep(2)
    return None


SNOW_ODDS = "https://mapservices.weather.noaa.gov/vector/rest/services/precip/wpc_prob_winter_precip/MapServer"


def fetch_snow_odds(previous: dict | None) -> dict | None:
    """The odds polygons over the route towns, one layer per day and depth. Skipped (None) while
    the last run's copy is fresh, and when any layer fails: the build then carries the old one."""
    if previous and time.time() - int((previous.get("snowOdds") or {}).get("fetched", 0)) < SNOW_ODDS_REFRESH_SECONDS:
        return None
    lats, lons = [stop.lat for stop in STOPS], [stop.lon for stop in STOPS]
    box = f"{min(lons) - 0.1},{min(lats) - 0.1},{max(lons) + 0.1},{max(lats) + 0.1}"
    layers = {
        key: optional(f"snow odds day {key[0]}, {key[1]}", lambda layer=layer: get(f"{SNOW_ODDS}/{layer}/query", {
            "geometry": box, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
            "spatialRel": "esriSpatialRelIntersects", "outFields": "outlook,start_time,end_time",
            "maxAllowableOffset": 0.02, "geometryPrecision": 3, "f": "json",
        }))
        for key, layer in SNOW_ODDS_LAYERS.items()
    }
    return layers if all(value is not None and "features" in value for value in layers.values()) else None


def fetch_discussions(previous: dict | None) -> dict | None:
    """Each forecast office's latest Area Forecast Discussion ({office: {issued, text}}), read at
    most hourly: the build carries the last copy in between. An office that fails is left out."""
    if previous and time.time() - int((previous.get("forecasters") or {}).get("fetched", 0)) < KEY_MESSAGES_REFRESH_SECONDS:
        return None

    def latest(office: str) -> dict:
        listed = get(f"{NWS}/products/types/AFD/locations/{office}")["@graph"][0]
        return {"issued": listed["issuanceTime"], "text": get(listed["@id"])["productText"]}

    found = {office: optional(f"forecast discussion {office}", lambda office=office: latest(office)) for office in FORECAST_OFFICES}
    return {office: value for office, value in found.items() if value} or None


STORM_OUTLOOK = "https://mapservices.weather.noaa.gov/experimental/rest/services/wpc_winter_storm_outlook/MapServer"


def fetch_storm_outlook(previous: dict | None) -> dict | None:
    """The four-day Winter Storm Outlook contours over the route towns, one layer per kind and
    day. Skipped (None) while the last run's copy is fresh, and when any layer fails."""
    if previous and time.time() - int((previous.get("stormOutlook") or {}).get("fetched", 0)) < SNOW_ODDS_REFRESH_SECONDS:
        return None
    lats, lons = [stop.lat for stop in STOPS], [stop.lon for stop in STOPS]
    box = f"{min(lons) - 0.1},{min(lats) - 0.1},{max(lons) + 0.1},{max(lats) + 0.1}"
    layers = {
        key: optional(f"storm outlook {key[0]} day {key[1]}", lambda layer=layer: get(f"{STORM_OUTLOOK}/{layer}/query", {
            "geometry": box, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
            "spatialRel": "esriSpatialRelIntersects", "outFields": "outlook,valid_time",
            "maxAllowableOffset": 0.02, "geometryPrecision": 3, "f": "json",
        }))
        for key, layer in STORM_OUTLOOK_LAYERS.items()
    }
    return layers if all(value is not None and "features" in value for value in layers.values()) else None


WSSI_P = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/wpc_wssi_p/MapServer"
WPS_OUTAGES = "https://www.wisconsinpublicservice.com/outagesummary/view/OutageEventJSON"


def fetch_week_ahead(previous: dict | None) -> dict | None:
    """The seven-day storm-impact contours over the route towns, one layer per level or cause,
    for the days that end at 12Z, plus the list of days the service covers. Skipped (None)
    while the last run's copy is fresh, and when any call fails."""
    if previous and time.time() - int((previous.get("weekAhead") or {}).get("fetched", 0)) < SNOW_ODDS_REFRESH_SECONDS:
        return None
    lats, lons = [stop.lat for stop in STOPS], [stop.lon for stop in STOPS]
    box = f"{min(lons) - 0.1},{min(lats) - 0.1},{max(lons) + 0.1},{max(lats) + 0.1}"
    daily = "validend LIKE '12Z%'"
    layers = {
        kind: optional(f"week ahead, {kind}", lambda layer=layer: get(f"{WSSI_P}/{layer}/query", {
            "where": daily, "geometry": box, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
            "spatialRel": "esriSpatialRelIntersects", "outFields": "prob,validend",
            "maxAllowableOffset": 0.04, "geometryPrecision": 3, "f": "json",
        }))
        for kind, layer in WEEK_AHEAD_LAYERS.items()
    }
    days = optional("week ahead, days", lambda: get(f"{WSSI_P}/{WEEK_AHEAD_LAYERS['minor']}/query", {
        "where": daily, "outFields": "validend", "returnDistinctValues": "true", "returnGeometry": "false", "f": "json",
    }))
    good = all(value is not None and "features" in value for value in [*layers.values(), days])
    return {"layers": layers, "days": days} if good else None


def fetch_extras(key: dict) -> dict:
    with ThreadPoolExecutor(max_workers=4) as pool:
        grids = dict(zip(
            (stop.grid for stop in STOPS),
            pool.map(
                lambda stop: optional(f"forecast {stop.name}", lambda: get(f"{NWS}/gridpoints/{stop.grid}")),
                STOPS,
            ),
        ))
    wssi = {
        day: optional(f"WSSI day {day}", lambda layer=layer: get(f"{WSSI}/{layer}/query", {
            "geometry": f"{WAUSAU.lon},{WAUSAU.lat}", "geometryType": "esriGeometryPoint",
            "inSR": 4326, "spatialRel": "esriSpatialRelIntersects",
            "outFields": "impact", "returnGeometry": "false", "f": "json",
        }))
        for day, layer in WSSI_LAYERS.items()
    }
    # The last run's own output, for "worse than an hour ago". Missing on a first run.
    previous = optional("previous run", lambda: get(PUBLISHED_URL, {"t": int(time.time())}))
    return {
        "odds": fetch_snow_odds(previous),
        "wso": fetch_storm_outlook(previous),
        "week": fetch_week_ahead(previous),
        "outages": optional("power outages", lambda: get(WPS_OUTAGES)),
        "afd": fetch_discussions(previous),
        "grids": {grid: data for grid, data in grids.items() if data},
        "observation": optional("Wausau observation", lambda: get(f"{NWS}/stations/KAUW/observations/latest")),
        "rwis": optional("roadside sensors", lambda: get(IEM_RWIS)),
        "signs": optional("message signs", lambda: get(f"{WI511}/v2/get/messagesigns", key)),
        "streams": optional("camera video streams", fetch_streams),
        "travel": optional("travel times", lambda: fetch_list(TRAVEL_LIST)),
        "snow": optional("snowfall reports", lambda: get(IEM_LSR, {"states": "WI", "hours": 48})),
        "notices": optional("511WI alerts", lambda: get(f"{WI511}/v2/get/alerts", key)),
        "wssi": wssi if all(wssi.values()) else None,
        "previous": previous,
    }


def build_safely(required: dict, extras: dict, now: int) -> dict:
    """Build with every optional source that builds on its own. One with an
    unexpected shape is logged and dropped rather than costing the run."""
    build(**required, now=now)  # the required sources alone must build
    good = {}
    for name, value in extras.items():
        try:
            build(**required, now=now, extras={name: value})
            good[name] = value
        except Exception as error:  # noqa: BLE001
            print(f"::warning::Optional source {name} dropped: {error!r}")
    return build(**required, now=now, extras=good)


def main() -> None:
    key = {"key": os.environ["WI511_KEY"], "format": "json"}
    required = {
        "winter": get(f"{WI511}/v3/get/winterroads", key),
        "events": get(f"{WI511}/v2/get/event", key),
        "cameras": get(f"{WI511}/v2/get/cameras", key),
        # Wanted on every run, but an outage at the Weather Service must not freeze
        # the road report: without it the page publishes and says alerts are unavailable.
        "nws": optional("NWS alerts", lambda: get(NWS_ALERTS)),
    }
    extras = fetch_extras(key)
    if extras["notices"] is not None:
        regions = sorted({str(r) for n in extras["notices"] for r in (n.get("Regions") or [])})
        print(f"511WI alerts: {len(extras['notices'])}; Regions values: {regions}")
    data = build_safely(required, extras, now=int(time.time()))
    for value in data["unknown"]:
        print(f"::warning::511WI sent an unknown {value}. Add it to scraper/config.py.")
    for area in data["areas"]:
        if data["inSeason"] and area["updated"] is None:
            print(f"::warning::Area {area['id']} matched no winter road segments. Check config.py against 511WI road names.")
    # Two things the page words itself without ever having seen the real values.
    for item in data["impact"]:
        if not any(level in item["level"].lower() for level in WSSI_LEVELS):
            print(f"::warning::Storm severity index sent an unknown level {item['level']!r}. Add it to config.WSSI_LEVELS and Outlook.tsx.")
        elif "winter weather area" not in item["level"].lower():
            print(f"::notice::Storm severity index level seen for the first time above the lowest: {item['level']!r} (day {item['day']}). Check the page's wording for it.")
    if extras["notices"] and not data["notices"]:
        print("::warning::511WI sent alerts but none named a county in config.REGION_COUNTIES. Check the Regions values printed above.")
    trends = {area["id"]: area["trend"] for area in data["areas"] if area["trend"]}
    print(f"History: {len(data['history'])} snapshots; trends: {trends or 'none'}")
    if not data["inSeason"]:
        print("::notice::511WI returned no winter road segments in coverage: publishing the off-season page.")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {OUTPUT}: {len(data['segments'])} segments, {len(data['events'])} events, "
        f"{len(data['cameras'])} cameras, {len(data['alerts'])} alerts, "
        f"{len(data['outlook'] or [])} outlook hours, {len(data['stations'])} sensors, "
        f"{len(data['signs'])} signs, {sum(1 for c in data['cameras'] if c['videoUrl'])} live streams, "
        f"{len(data['travelTimes'])} travel times, {len(data['notices'])} 511 notices"
    )


if __name__ == "__main__":
    main()
