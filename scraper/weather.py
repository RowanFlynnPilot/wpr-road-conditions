"""Turn NWS forecast-grid, observation and severity-index responses into page data.

Pure functions only. The NWS grid gives each quantity as a list of values with
ISO-8601 intervals of mixed length ("2026-12-15T15:00:00+00:00/PT6H"); `_hourly`
expands one into {hour start (unix): value}.
"""
import re
from datetime import datetime, timedelta, timezone
from math import acos, asin, cos, degrees, floor, radians, sin, tan

_DURATION = re.compile(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?)?")
HOUR = 3600
MM_PER_INCH = 25.4
KM_PER_MILE = 1.609344

# Grid "weather" types, grouped into what a driver needs to know. First match wins.
_WX = (
    ("ice", {"freezing_rain", "freezing_drizzle", "ice_pellets", "sleet", "freezing_spray"}),
    ("snow", {"snow", "snow_showers", "blowing_snow", "ice_crystals"}),
    ("rain", {"rain", "rain_showers", "drizzle", "thunderstorms"}),
    ("fog", {"fog", "freezing_fog", "ice_fog"}),
)


def _unix(iso: str) -> int:
    return int(datetime.fromisoformat(iso).timestamp())


def _hourly(grid: dict, field: str, spread: bool = False) -> dict[int, object]:
    """Expand one grid quantity to hourly values. `spread` divides a total
    (snowfall, ice) evenly across its interval instead of repeating it."""
    out: dict[int, object] = {}
    for item in grid[field]["values"]:
        start, duration = item["validTime"].split("/")
        match = _DURATION.fullmatch(duration)
        hours = int(match[1] or 0) * 24 + int(match[2] or 0)
        if hours == 0:
            raise ValueError(f"Unexpected NWS interval: {item['validTime']!r}")
        value = item["value"]
        if spread and value is not None:
            value = value / hours
        first = _unix(start)
        for i in range(hours):
            out[first + i * HOUR] = value
    return out


def _f(celsius):
    return None if celsius is None else round(celsius * 9 / 5 + 32)


def _mph(kmh):
    return None if kmh is None else round(kmh / KM_PER_MILE)


def _inches(mm):
    return 0.0 if mm is None else mm / MM_PER_INCH


def _wx(weather: list | None, sky) -> str:
    kinds = {w["weather"] for w in weather or [] if w["weather"]}
    found = [name for name, members in _WX if kinds & members]
    if "ice" in found or {"snow", "rain"} <= set(found):
        return "ice" if "ice" in found else "mix"
    if found:
        return found[0]
    if sky is None:
        return "cloudy"
    return "clear" if sky < 30 else "partly" if sky < 70 else "cloudy"


def sun_times(day: datetime, lat: float, lon: float) -> tuple[int, int]:
    """Sunrise and sunset (unix) for the UTC calendar date of `day`'s local noon.
    NOAA's general solar position approximation; good to a couple of minutes."""
    n = day.timetuple().tm_yday
    gamma = 2 * 3.141592653589793 / 365 * (n - 1)
    eqtime = 229.18 * (
        0.000075 + 0.001868 * cos(gamma) - 0.032077 * sin(gamma)
        - 0.014615 * cos(2 * gamma) - 0.040849 * sin(2 * gamma)
    )
    decl = (
        0.006918 - 0.399912 * cos(gamma) + 0.070257 * sin(gamma)
        - 0.006758 * cos(2 * gamma) + 0.000907 * sin(2 * gamma)
        - 0.002697 * cos(3 * gamma) + 0.00148 * sin(3 * gamma)
    )
    ha = degrees(acos(cos(radians(90.833)) / (cos(radians(lat)) * cos(decl)) - tan(radians(lat)) * tan(decl)))
    midnight = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    rise = 720 - 4 * (lon + ha) - eqtime
    sset = 720 - 4 * (lon - ha) - eqtime
    return (
        int((midnight + timedelta(minutes=rise)).timestamp()),
        int((midnight + timedelta(minutes=sset)).timestamp()),
    )


def _is_day(ts: int, lat: float, lon: float) -> bool:
    # Mid-hour, against the sun times of the local (approximately UTC-6) date.
    moment = datetime.fromtimestamp(ts + HOUR // 2, timezone.utc)
    rise, sset = sun_times(moment - timedelta(hours=6), lat, lon)
    return rise <= moment.timestamp() < sset


def build_hours(grid: dict, now: int, count: int, lat: float, lon: float) -> list[dict]:
    """Hour-by-hour driving weather starting with the current hour."""
    props = grid["properties"]
    series = {
        name: _hourly(props, field, spread)
        for name, field, spread in (
            ("temp", "temperature", False),
            ("chill", "windChill", False),
            ("apparent", "apparentTemperature", False),
            ("pop", "probabilityOfPrecipitation", False),
            ("snow", "snowfallAmount", True),
            ("ice", "iceAccumulation", True),
            ("gust", "windGust", False),
            ("wind", "windSpeed", False),
            ("vis", "visibility", False),
            ("sky", "skyCover", False),
            ("weather", "weather", False),
        )
    }
    start = floor(now / HOUR) * HOUR
    hours = []
    for ts in range(start, start + count * HOUR, HOUR):
        temp = series["temp"].get(ts)
        if temp is None:
            break  # the grid has run out, or was issued after this hour
        chill = series["chill"].get(ts)
        vis = series["vis"].get(ts)
        hours.append({
            "t": ts,
            "temp": _f(temp),
            "feels": _f(chill if chill is not None else series["apparent"].get(ts, temp)),
            "pop": round(series["pop"].get(ts) or 0),
            "snow": round(_inches(series["snow"].get(ts)), 2),
            "ice": round(_inches(series["ice"].get(ts)), 2),
            "wind": _mph(series["wind"].get(ts)),
            "gust": _mph(series["gust"].get(ts)),
            "vis": None if vis is None else round(vis / 1000 / KM_PER_MILE, 1),
            "wx": _wx(series["weather"].get(ts), series["sky"].get(ts)),
            "day": _is_day(ts, lat, lon),
        })
    if len(hours) < 12:
        raise ValueError(f"NWS grid covers only {len(hours)} hours from now")
    return hours


def summarize_stop(hours: list[dict]) -> dict:
    """Totals for one town over the hours given (the next 24)."""
    snowy = [h for h in hours if h["snow"] >= 0.05 or h["ice"] > 0]
    gusts = [h["gust"] for h in hours if h["gust"] is not None]
    return {
        "temp": hours[0]["temp"],
        "low": min(h["temp"] for h in hours),
        "snow": round(sum(h["snow"] for h in hours), 1),
        "ice": round(sum(h["ice"] for h in hours), 2),
        "gust": max(gusts) if gusts else None,
        "wx": hours[0]["wx"],
        "snowStart": snowy[0]["t"] if snowy else None,
    }


def build_current(observation: dict) -> dict | None:
    """Latest airport observation. None when the station reported no temperature."""
    props = observation["properties"]
    value = lambda key: (props.get(key) or {}).get("value")
    temp = value("temperature")
    if temp is None:
        return None
    chill = value("windChill")
    vis = value("visibility")
    return {
        "temp": _f(temp),
        "feels": _f(chill if chill is not None else temp),
        "wind": _mph(value("windSpeed")),
        "gust": _mph(value("windGust")),
        "windDir": value("windDirection"),
        "vis": None if vis is None else round(vis / 1000 / KM_PER_MILE, 1),
        "text": props.get("textDescription") or None,
        "observed": _unix(props["timestamp"]),
    }


def build_impact(wssi: dict[int, dict]) -> list[dict]:
    """NWS Winter Storm Severity Index at Wausau: [{day, level}] for days with any
    impact. An empty feature list means none is forecast."""
    impact = []
    for day in sorted(wssi):
        features = wssi[day]["features"]
        if features:
            impact.append({"day": day, "level": features[0]["attributes"]["impact"]})
    return impact


def _inside(lon: float, lat: float, rings: list[list[list[float]]]) -> bool:
    """Even-odd test of a point against a polygon's rings (holes included)."""
    inside = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if (y1 > lat) != (y2 > lat) and lon < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
                inside = not inside
    return inside


def _utc(text: str) -> int:
    return int(datetime.strptime(text, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp())


def build_snow_odds(raw: dict, stops, bands: tuple[str, ...]) -> dict[str, list[dict]]:
    """The Weather Prediction Center's odds of a heavy snow at each town. `raw` maps
    (day, inches) to that layer's polygons over the region; each polygon is one band of odds.
    Returns {town: [{start, end, odds: {"4": "moderate", "8": "slight"}}]}, days with odds only."""
    towns: dict[str, list[dict]] = {}
    for stop in stops:
        days: dict[int, dict] = {}
        for (day, inches), layer in sorted(raw.items(), key=lambda item: (item[0][0], str(item[0][1]))):
            best = -1
            span = None
            for feature in layer.get("features", []):
                word = str(feature["attributes"].get("outlook") or "").split(" ")[0].lower()
                if word not in bands or not _inside(stop.lon, stop.lat, feature.get("geometry", {}).get("rings", [])):
                    continue
                if bands.index(word) > best:
                    best = bands.index(word)
                    span = (_utc(feature["attributes"]["start_time"]), _utc(feature["attributes"]["end_time"]))
            if best >= 0 and span:
                entry = days.setdefault(day, {"start": span[0], "end": span[1], "odds": {}})
                entry["odds"][str(inches)] = bands[best]
        if days:
            towns[stop.name] = [days[day] for day in sorted(days)]
    return towns


def _valid(text: str) -> int | None:
    """'12Z Wed Dec 23 2026' as unix seconds; None for anything else."""
    try:
        return int(datetime.strptime(text.strip(), "%HZ %a %b %d %Y").replace(tzinfo=timezone.utc).timestamp())
    except ValueError:
        return None


def build_storm_outlook(raw: dict, stops) -> dict:
    """The Winter Storm Outlook at each town. `raw` maps (kind, day) to that layer's contours over
    the region; a contour's `outlook` starts with its percent ("30% Probability of Exceeding
    Warning Criteria"; "<10%" is the rest of the country and counts for nothing). A town takes
    the highest contour it sits inside. Returns {"through": the last hour covered,
    "towns": {town: [{start, end, snow?, ice?}]}}, days with a chance only."""
    ends: dict[int, int] = {}
    towns: dict[str, dict[int, dict]] = {}
    for (kind, day), layer in sorted(raw.items()):
        for feature in layer.get("features", []):
            attributes = feature["attributes"]
            end = _valid(str(attributes.get("valid_time") or ""))
            if end is None:
                continue
            ends[day] = end
            word = str(attributes.get("outlook") or "").split("%")[0].strip()
            if not word.isdigit():
                continue
            rings = feature.get("geometry", {}).get("rings", [])
            for stop in stops:
                if not _inside(stop.lon, stop.lat, rings):
                    continue
                entry = towns.setdefault(stop.name, {}).setdefault(day, {"start": end - 86400, "end": end})
                entry[kind] = max(int(word), entry.get(kind, 0))
    return {
        "through": max(ends.values()) if ends else None,
        "towns": {name: [days[day] for day in sorted(days)] for name, days in towns.items()},
    }


def build_week_ahead(raw: dict, stops, least: int) -> dict:
    """The seven-day storm-impact odds at each town. `raw["layers"]` maps a kind ("minor",
    "moderate", "major" overall; "ice", "blowing" for those causes at minor level) to that
    layer's contours over the region, each with its percent (`prob`) and the 24 hours it covers
    (`validend` like "12Z 2026/12/24"). A town takes the highest contour it sits inside;
    chances under `least` percent are left out. `raw["days"]` lists every day the service
    covers. Returns {"through": the last hour covered, "towns": {town: [{start, end, minor?,
    moderate?, major?, ice?, blowing?}]}}, days with a chance only."""

    def end_of(text) -> int | None:
        try:
            return int(datetime.strptime(str(text).strip(), "%HZ %Y/%m/%d").replace(tzinfo=timezone.utc).timestamp())
        except ValueError:
            return None

    ends = [end_of(feature["attributes"].get("validend")) for feature in raw["days"].get("features", [])]
    towns: dict[str, dict[int, dict]] = {}
    for kind, layer in raw["layers"].items():
        for feature in layer.get("features", []):
            attributes = feature["attributes"]
            end = end_of(attributes.get("validend"))
            percent = attributes.get("prob")
            if end is None or percent is None or percent < least:
                continue
            rings = feature.get("geometry", {}).get("rings", [])
            for stop in stops:
                if not _inside(stop.lon, stop.lat, rings):
                    continue
                entry = towns.setdefault(stop.name, {}).setdefault(end, {"start": end - 86400, "end": end})
                entry[kind] = max(int(percent), entry.get(kind, 0))
    return {
        "through": max((end for end in ends if end is not None), default=None),
        "towns": {name: [days[end] for end in sorted(days)] for name, days in towns.items()},
    }


def key_messages(text: str, most: int) -> list[str]:
    """The bullets under "KEY MESSAGES" in a forecast discussion, each as one line of prose.
    The section runs to the "&&" that ends it; a discussion without one gives []."""
    lines = text.splitlines()
    start = next((n for n, line in enumerate(lines) if "KEY MESSAGES" in line.upper()), None)
    if start is None:
        return []
    items: list[str] = []
    for line in lines[start + 1:]:
        stripped = line.strip()
        if stripped.startswith("&&") or stripped.startswith("$$"):
            break
        if stripped[:2] in ("- ", "* ") or stripped[:1] == "\u2022":
            items.append(stripped.lstrip("-*\u2022 ").strip())
        elif stripped and items:
            items[-1] = f"{items[-1]} {stripped}"
        elif stripped and stripped.startswith("."):
            break  # the next section's heading (".DISCUSSION...")
    return [" ".join(item.split()) for item in items if item][:most]
