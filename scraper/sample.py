"""Invented storm-day responses in the documented 511WI / NWS shapes.

Used by the tests and by `python -m scraper.make_sample`, which writes a
conditions.json so the front end can be developed before the API key arrives.
None of this is real data.
"""
import time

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
    _segment(13, "I-94", "Dane", "Normal", "Dry", (43.10, -89.20), (43.05, -88.80), "between Madison and Lake Mills"),
]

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
        "Description": "Roadwork - Ramp Full Closure on US 10 EB at ON RAMP FROM COUNTY AP. Daily, 08:30 PM - 04:00 AM",
        "LastUpdated": NOW - 5000, "Latitude": 44.28, "Longitude": -88.60,
        "EventType": "closures", "IsFullClosure": True, "County": "Winnebago",
    },
    {
        "ID": 504, "Organization": "WZDx", "RoadwayName": "US-51", "DirectionOfTravel": "S",
        "Description": "Bridge work on US 51 southbound, right lane closed.",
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
