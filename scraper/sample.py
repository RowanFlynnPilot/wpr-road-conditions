"""Invented storm-day responses in the documented 511WI / NWS shapes.

Used by the tests and by `python -m scraper.make_sample`, which writes a
conditions.json so the front end can be developed before the API key arrives.
None of this is real data.
"""
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import polyline

NOW = int(time.time())


def _segment(id_, roadway, counties, condition, surface, start, end, location):
    steps = 8
    points = [
        (start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps)
        for i in range(steps + 1)
    ]
    return {
        "Id": id_,
        "LocationDescription": location,
        "Overall Condition": condition,
        "AreaName": counties,
        "RoadwayName": roadway,
        "EncodedPolyline": [polyline.encode(points)],
        "LastUpdated": NOW - 600,
        "RoadSurface": surface,
    }


WINTER = [
    _segment(1, "I-39", "Marathon", "Partially Covered", "Snow", (44.93, -89.64), (44.75, -89.60), "between WIS 29 and WIS 153"),
    _segment(2, "I-39", "Portage", "Normal", "Wet", (44.75, -89.60), (44.30, -89.52), "between WIS 153 and WIS 54"),
    _segment(3, "I-39", "Waushara", "Normal", "Dry", (44.30, -89.52), (43.60, -89.47), "between WIS 54 and WIS 33"),
    _segment(4, "US-51", "Marathon", "Completely Covered", "Snow", (44.98, -89.66), (45.25, -89.70), "between Wausau and Merrill"),
    _segment(5, "US-51", "Lincoln", "Travel Not Advised", "Ice", (45.25, -89.70), (45.85, -89.72), "between Merrill and Minocqua"),
    _segment(6, "WI-29", "Marathon", "Partially Covered", "Slush", (44.93, -89.70), (44.95, -90.30), "between Wausau and Abbotsford"),
    _segment(7, "WI-29", "Clark", "Normal", "Wet", (44.95, -90.30), (44.92, -91.35), "between Abbotsford and Chippewa Falls"),
    _segment(8, "WI-29", "Marathon", "Normal", "Wet", (44.92, -89.60), (44.78, -88.60), "between Wausau and Shawano"),
    _segment(9, "WI-29", "Shawano", "No Report", "Unknown", (44.78, -88.60), (44.55, -88.10), "between Shawano and Green Bay"),
    _segment(10, "US-10", "Portage", "Normal", "Dry", (44.47, -89.52), (44.35, -88.95), "between Stevens Point and Waupaca"),
    _segment(11, "US-10, WI-441", "Waupaca", "Normal", "Dry", (44.35, -88.95), (44.27, -88.50), "between Waupaca and Appleton"),
    _segment(12, "WI-52", "Marathon", "Partially Covered", "Snow", (44.96, -89.60), (45.05, -89.30), "between Wausau and County Y"),
    _segment(14, "WI-97", "Marathon", "Partially Covered", "Snow", (44.94, -90.08), (44.69, -90.16), "between WIS 29 and Marshfield"),
    _segment(15, "WI-97", "Marathon", "Normal", "Wet", (44.95, -90.08), (45.14, -90.10), "between WIS 29 and Athens"),
    _segment(16, "WI-34", "Portage", "Normal", "Wet", (44.72, -89.68), (44.50, -89.80), "between I-39 and Rudolph"),
    _segment(17, "WI-34", "Wood", "Normal", "Wet", (44.50, -89.80), (44.40, -89.82), "between Rudolph and Wisconsin Rapids"),
    _segment(18, "US-45", "Langlade", "Completely Covered", "Snow", (45.03, -89.20), (45.13, -89.15), "between the Shawano County line and Antigo"),
    _segment(19, "WI-13", "Clark", "Partially Covered", "Snow", (44.95, -90.32), (45.03, -90.33), "between Abbotsford and the Taylor County line"),
    _segment(20, "WI-13", "Taylor", "Partially Covered", "Snow", (45.03, -90.33), (45.13, -90.34), "between the Clark County line and Medford"),
    _segment(21, "WI-64", "Lincoln", "Completely Covered", "Snow", (45.18, -89.66), (45.22, -89.48), "between Merrill and WIS 17"),
    _segment(22, "WI-17", "Oneida", "Travel Not Advised", "Ice", (45.40, -89.45), (45.62, -89.41), "between County Q and Rhinelander"),
    _segment(23, "WI-54", "Wood", "Normal", "Wet", (44.39, -89.80), (44.42, -89.62), "between Wisconsin Rapids and the Portage County line"),
    _segment(24, "US-8", "Oneida", "Completely Covered", "Snow", (45.55, -89.75), (45.62, -89.45), "between the Lincoln County line and WIS 47"),
    _segment(13, "I-94", "Dane", "Normal", "Dry", (43.10, -89.20), (43.05, -88.80), "between Madison and Lake Mills"),
]

def _daily(opens: str, closes: str, days: int = 0) -> str:
    """A work-zone schedule sentence in 511WI's wording, starting `days` from today."""
    local = datetime.fromtimestamp(NOW, ZoneInfo("America/Chicago"))
    first = (local + timedelta(days=days)).strftime("%m/%d/%Y")
    last = (local + timedelta(days=days + 1)).strftime("%m/%d/%Y")
    return f"Daily from {first} to {last}, {opens} - {closes}"


EVENTS = [
    {
        "ID": 501, "Organization": "ERS", "RoadwayName": "US-51", "DirectionOfTravel": "N",
        "Description": "Crash blocking the right lane on US 51 northbound near County K.",
        "LastUpdated": NOW - 900, "Latitude": 45.10, "Longitude": -89.68,
        "EventType": "accidentsAndIncidents", "IsFullClosure": False, "County": "Marathon",
    },
    {
        "ID": 502, "Organization": "ERS", "RoadwayName": "WI-153", "DirectionOfTravel": "Unknown",
        "Description": "WIS 153 closed in both directions at County X because of a jackknifed semi.",
        "LastUpdated": NOW - 300, "Latitude": 44.79, "Longitude": -89.55,
        "EventType": "closures", "IsFullClosure": True, "County": "Marathon",
    },
    {
        "ID": 505, "Organization": "WZDx", "RoadwayName": "US-10", "DirectionOfTravel": "E",
        "Description": "Roadwork - Ramp Full Closure on US 10 EB at ON RAMP FROM COUNTY AP. " + _daily("12:00 AM", "11:59 PM"),
        "LastUpdated": NOW - 5000, "Latitude": 44.28, "Longitude": -88.60,
        "EventType": "closures", "IsFullClosure": True, "County": "Winnebago",
    },
    {
        "ID": 504, "Organization": "WZDx", "RoadwayName": "US-51", "DirectionOfTravel": "S",
        "Description": "Bridge work on US 51 southbound, right lane closed. " + _daily("12:00 AM", "12:01 AM", days=3),
        "LastUpdated": NOW - 90000, "Latitude": 45.20, "Longitude": -89.69,
        "EventType": "roadwork", "IsFullClosure": False, "County": "Lincoln",
    },
    {
        "ID": 503, "Organization": "WZDx", "RoadwayName": "I-43", "DirectionOfTravel": "Southbound",
        "Description": "Roadwork on I-43 southbound.",
        "LastUpdated": NOW - 4000, "Latitude": 43.40, "Longitude": -87.90,
        "EventType": "specialEvents", "IsFullClosure": False, "County": None,
    },
]

CAMERAS = [
    {
        "Id": 901, "Roadway": "I-39/US 51", "Latitude": 44.90, "Longitude": -89.63,
        "Location": "I-39 at WIS 29 (Rib Mountain)", "County": "Marathon",
        "Views": [{"Id": 1, "Url": "https://511wi.gov/map/Cctv/901", "Status": "Enabled", "Description": ""}],
    },
    {
        "Id": 902, "Roadway": "WIS 29", "Latitude": 44.94, "Longitude": -90.10,
        "Location": "WIS 29 at WIS 97 (Marathon City)", "County": "Marathon",
        "Views": [{"Id": 2, "Url": "https://511wi.gov/map/Cctv/902", "Status": "Disabled", "Description": ""}],
    },
    {
        "Id": 903, "Roadway": "I-94", "Latitude": 43.03, "Longitude": -88.00,
        "Location": "I-94 at Moorland Rd", "County": "",
        "Views": [{"Id": 3, "Url": "https://511wi.gov/map/Cctv/903", "Status": "Enabled", "Description": ""}],
    },
]

NWS = {
    "features": [
        {"properties": {
            "id": "urn:oid:sample.1", "event": "Winter Storm Warning", "severity": "Severe",
            "headline": "Winter Storm Warning until 6 a.m. Saturday",
            "areaDesc": "Lincoln; Oneida; Marathon",
            "geocode": {"SAME": ["055069", "055085", "055073"]},
            "ends": "2026-12-12T06:00:00-06:00", "expires": "2026-12-12T00:00:00-06:00",
            "instruction": "Travel could be very difficult. If you must travel, keep an extra flashlight, food and water in your vehicle.",
        }},
        {"properties": {
            "id": "urn:oid:sample.2", "event": "Winter Weather Advisory", "severity": "Moderate",
            "headline": "Winter Weather Advisory for Milwaukee County",
            "areaDesc": "Milwaukee; Racine", "geocode": {"SAME": ["055079", "055101"]}, "ends": None, "expires": "2026-12-12T00:00:00-06:00",
            "instruction": None,
        }},
        {"properties": {
            "id": "urn:oid:sample.3", "event": "Flood Advisory", "severity": "Minor",
            "headline": "Flood Advisory", "areaDesc": "Marathon", "geocode": {"SAME": ["055073"]}, "ends": None,
            "expires": "2026-12-12T00:00:00-06:00", "instruction": None,
        }},
    ]
}


def _grid(base_f: float, snow_in: float, starts_in: int, lasts: int = 10) -> dict:
    """An invented NWS forecast grid: `snow_in` inches falling over `lasts` hours,
    beginning `starts_in` hours from now, with temperatures sliding from `base_f`."""
    start = NOW // 3600 * 3600 - 3600
    iso = lambda i, hours: f"{datetime.fromtimestamp(start + i * 3600, timezone.utc).isoformat()}/PT{hours}H"
    snowing = lambda i: snow_in > 0 and starts_in <= i - 1 < starts_in + lasts
    celsius = lambda f: (f - 32) * 5 / 9
    hourly = lambda fn: {"values": [{"validTime": iso(i, 1), "value": fn(i)} for i in range(48)]}
    return {"properties": {
        "temperature": hourly(lambda i: celsius(base_f - i * 0.4)),
        "windChill": hourly(lambda i: celsius(base_f - i * 0.4 - 9)),
        "apparentTemperature": hourly(lambda i: celsius(base_f - i * 0.4 - 9)),
        "probabilityOfPrecipitation": hourly(lambda i: 90 if snowing(i) else 10),
        "windGust": hourly(lambda i: 55 if snowing(i) else 25),
        "windSpeed": hourly(lambda i: 30 if snowing(i) else 14),
        "visibility": hourly(lambda i: 1600 if snowing(i) else 16093),
        "skyCover": hourly(lambda i: 100 if snowing(i) else 20 if i > starts_in + lasts else 80),
        "snowfallAmount": hourly(lambda i: snow_in * 25.4 / lasts if snowing(i) else 0),
        "iceAccumulation": {"values": [{"validTime": iso(0, 48), "value": 0}]},
        "weather": hourly(lambda i: [{"weather": "snow" if snowing(i) else None}]),
    }}


# Heaviest to the north, tapering south and east.
_STORM = {
    "GRB/25,50": (27, 5.2, 0), "GRB/23,61": (25, 7.0, 0), "GRB/20,74": (22, 8.5, 0), "GRB/20,93": (19, 9.5, 0),
    "GRB/27,30": (30, 2.4, 2), "MKX/35,86": (33, 0.4, 5), "MKX/38,64": (35, 0.0, 0),
    "GRB/2,49": (26, 4.1, 0), "ARX/77,116": (26, 3.0, 0), "MPX/170,71": (25, 1.8, 0),
    "GRB/40,45": (28, 3.6, 1), "GRB/59,44": (29, 2.2, 2), "GRB/79,32": (31, 1.1, 4),
    "GRB/44,23": (31, 1.5, 3), "GRB/66,20": (32, 0.6, 5),
}

def _image(image_id: int, url: str | None, **over) -> dict:
    return {"id": image_id, "imageUrl": f"/map/Cctv/{image_id}", "videoUrl": url,
            "videoType": "application/x-mpegURL", "isVideoAuthRequired": False,
            "videoDisabled": False, "disabled": False, "blocked": False, **over}


_STREAM = "https://cctv1.dot.wi.gov/rtplive/CCTV-37-0004/playlist.m3u8"

EXTRAS = {
    # 511WI's camera listing: one site per camera, each with the still and its live stream.
    "streams": [
        {"id": 1, "images": [_image(901, _STREAM)]},
        {"id": 2, "images": [_image(902, _STREAM)]},
        {"id": 3, "images": [_image(903, _STREAM)]},
    ],
    "grids": {grid: _grid(*profile) for grid, profile in _STORM.items()},
    "observation": {"properties": {
        "timestamp": datetime.fromtimestamp(NOW - 900, timezone.utc).isoformat(),
        "textDescription": "Light Snow",
        "temperature": {"value": -3.0}, "windChill": {"value": -9.5},
        "windSpeed": {"value": 27.8}, "windGust": {"value": 51.9}, "windDirection": {"value": 330},
        "visibility": {"value": 2400},
    }},
    "snow": {"type": "FeatureCollection", "features": [
        {"properties": {**_report, **extra}} for _report in [{
            "type": "S", "unit": "Inch", "state": "WI", "source": "Trained Spotter", "county": "Marathon",
        }] for extra in [
            {"city": "2 N Wausau", "lat": 44.99, "lon": -89.63, "magf": 4.5,
             "valid": datetime.fromtimestamp(NOW - 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
            # The same place two hours earlier: only the later one is kept.
            {"city": "2 N Wausau", "lat": 44.99, "lon": -89.63, "magf": 2.0,
             "valid": datetime.fromtimestamp(NOW - 3 * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
            {"city": "Merrill", "county": "Lincoln", "lat": 45.18, "lon": -89.68, "magf": 6.2, "source": "CoCoRaHS",
             "valid": datetime.fromtimestamp(NOW - 7200, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
            # Too far away, too old, a trace, and hail: all dropped.
            {"city": "Superior", "lat": 46.72, "lon": -92.10, "magf": 9.0,
             "valid": datetime.fromtimestamp(NOW - 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
            {"city": "Mosinee", "lat": 44.79, "lon": -89.70, "magf": 3.0,
             "valid": datetime.fromtimestamp(NOW - 60 * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
            {"city": "Stratford", "lat": 44.80, "lon": -90.08, "magf": 0.0001,
             "valid": datetime.fromtimestamp(NOW - 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
            {"city": "Antigo", "lat": 45.14, "lon": -89.15, "magf": 1.0, "type": "H",
             "valid": datetime.fromtimestamp(NOW - 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
        ]
    ]},
    "rwis": {"data": [
        {"station": "WI117", "name": "I-39 @ CTH N Wausau ", "county": "Marathon", "lat": 44.9116, "lon": -89.6501,
         "tmpf": 26.4, "scond0": "Snow Warning", "vsby": 1.5,
         "utc_valid": datetime.fromtimestamp(NOW - 1200, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
        {"station": "WI058", "name": "Tomahawk - USH 8 @ USH 51", "county": "Lincoln", "lat": 45.5439, "lon": -89.6719,
         "tmpf": 21.0, "scond0": "Ice Warning", "vsby": 0.8,
         "utc_valid": datetime.fromtimestamp(NOW - 1200, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
        {"station": "WI086", "name": "Theresa - I41 at HWY 28 ", "county": "Dodge", "lat": 43.5368, "lon": -88.4039,
         "tmpf": 33.0, "scond0": "Wet", "vsby": None,
         "utc_valid": datetime.fromtimestamp(NOW - 1200, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
        {"station": "WI055", "name": "Lake DuBay - I-39 @ CTH C", "county": "Marathon", "lat": 44.7138, "lon": -89.6602,
         "tmpf": 28.0, "scond0": "Wet", "vsby": 4.0,
         "utc_valid": datetime.fromtimestamp(NOW - 86400, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
    ]},
    "signs": [
        {"Id": "NC--101", "Name": "I-39 SB at Bus 51 (Rothschild)", "Roadway": "I-39", "DirectionOfTravel": "Southbound",
         "Messages": ["WINTER STORM WARNING\nREDUCE SPEED\nALLOW EXTRA TIME"],
         "Latitude": 44.88, "Longitude": -89.63, "LastUpdated": NOW - 1800, "County": "Marathon"},
        {"Id": "NC--102", "Name": "US 51 NB at County K", "Roadway": "US-51", "DirectionOfTravel": "Northbound",
         "Messages": ["CRASH AHEAD\nRIGHT LANE BLOCKED", "NO_MESSAGE", "KNOW BEFORE\nYOU GO\n511WI.GOV"],
         "Latitude": 45.08, "Longitude": -89.67, "LastUpdated": NOW - 600, "County": "Marathon"},
        {"Id": "NC--103", "Name": "WIS 29 EB at Martin Ln", "Roadway": "WI-29", "DirectionOfTravel": "Eastbound",
         "Messages": ["KNOW BEFORE YOU GO\n511WI.GOV"],
         "Latitude": 44.93, "Longitude": -89.80, "LastUpdated": NOW - 600, "County": "Marathon"},
        {"Id": "MILWAUKEE--1426", "Name": "I-94 EB at 190th St", "Roadway": "I-94", "DirectionOfTravel": "Eastbound",
         "Messages": ["NO_MESSAGE"], "Latitude": 44.94, "Longitude": -92.41, "LastUpdated": NOW},
    ],
    "wssi": {
        1: {"features": [{"attributes": {"impact": "Moderate Impacts"}}]},
        2: {"features": [{"attributes": {"impact": "Minor Impacts"}}]},
        3: {"features": []},
    },
    "travel": [
        {"DT_RowId": "9001", "routeName": "US 51 SB WIS 29 West to WIS 29 East", "county": "Marathon",
         "distance": "9", "travelTime": "16", "travelTimeNominal": "9", "delay": "7",
         "lastUpdated": datetime.fromtimestamp(NOW - 300, ZoneInfo("America/Chicago")).strftime("%m/%d/%y, %I:%M %p")},
        {"DT_RowId": "9002", "routeName": "WIS 29 EB County O to US 51", "county": "Marathon",
         "distance": "6", "travelTime": "6", "travelTimeNominal": "6", "delay": "0",
         "lastUpdated": datetime.fromtimestamp(NOW - 300, ZoneInfo("America/Chicago")).strftime("%m/%d/%y, %I:%M %p")},
        {"DT_RowId": "9003", "routeName": "I-39 NB Maple Ridge Rd to WIS 29 East", "county": "Marathon",
         "distance": "6", "travelTime": "6", "travelTimeNominal": "6", "delay": "0",
         "lastUpdated": datetime.fromtimestamp(NOW - 4 * 86400, ZoneInfo("America/Chicago")).strftime("%m/%d/%y, %I:%M %p")},
        {"DT_RowId": "9004", "routeName": "I-94 EB Zoo to Marquette", "county": "Milwaukee",
         "distance": "5", "travelTime": "9", "travelTimeNominal": "5", "delay": "4",
         "lastUpdated": datetime.fromtimestamp(NOW - 300, ZoneInfo("America/Chicago")).strftime("%m/%d/%y, %I:%M %p")},
    ],
    "notices": [
        {"Message": "Winter storm: WisDOT advises against travel in north central Wisconsin tonight.",
         "Regions": ["Lincoln", "Marathon", "Oneida"], "HighImportance": True},
        {"Message": "Zoo Interchange ramp closed this weekend.", "Regions": ["Milwaukee", "Waukesha"], "HighImportance": False},
    ],
}
