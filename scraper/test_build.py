import copy

import pytest

from . import polyline, roads, sample
from .build import build


@pytest.fixture
def data():
    return build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)


def area(data, area_id):
    return next(a for a in data["areas"] if a["id"] == area_id)


def test_polyline_round_trip():
    points = [(44.95914, -89.63012), (44.5, -89.5), (43.07295, -89.38669)]
    assert polyline.decode(polyline.encode(points)) == points


def test_polyline_known_value():
    # Example from Google's polyline algorithm documentation.
    assert polyline.decode("_p~iF~ps|U_ulLnnqC_mqNvxq`@") == [
        (38.5, -120.2), (40.7, -120.95), (43.252, -126.453),
    ]


def test_miles_wausau_to_madison_is_plausible():
    assert 125 < polyline.miles([(44.9591, -89.6301), (43.0731, -89.4012)]) < 135


def test_out_of_coverage_segments_are_dropped(data):
    by_id = {s["id"]: s for s in data["segments"]}
    assert 13 not in by_id
    assert by_id[12]["areas"] == ["county"]  # Marathon County, on no route
    assert by_id[1]["areas"] == ["county", "south"]
    assert by_id[2]["areas"] == ["south"]


def test_worst_condition_per_area(data):
    assert {a["id"]: a["worst"] for a in data["areas"]} == {
        "county": "Completely Covered",
        "south": "Partially Covered",
        "north": "Travel Not Advised",
        "west": "Partially Covered",
        "east": "Normal",  # "No Report" miles never count as worst
        "fox-valley": "Normal",
    }


def test_county_is_first_card(data):
    assert data["areas"][0]["id"] == "county"


def test_roadwork_is_not_counted_as_an_incident(data):
    north = area(data, "north")
    assert (north["incidentCount"], north["closureCount"], north["alertCount"]) == (1, 0, 1)
    assert 504 in {e["id"] for e in data["events"]}  # still listed, just not counted
    assert north["miles"]["Travel Not Advised"] > 30


def test_scheduled_roadwork_closure_is_not_an_unplanned_closure(data):
    fox = area(data, "fox-valley")
    assert (fox["closureCount"], fox["scheduledClosureCount"]) == (0, 1)
    county = area(data, "county")
    assert (county["closureCount"], county["scheduledClosureCount"]) == (1, 0)


def test_county_counts(data):
    county = area(data, "county")
    assert (county["incidentCount"], county["closureCount"], county["alertCount"]) == (1, 1, 1)


def test_events_cameras_filtered(data):
    assert {e["id"] for e in data["events"]} == {501, 502, 504, 505}
    assert {c["id"] for c in data["cameras"]} == {901}  # 902 disabled, 903 out of area


def test_alerts_match_on_same_codes(data):
    assert [a["event"] for a in data["alerts"]] == ["Winter Storm Warning"]
    alert = data["alerts"][0]
    assert alert["counties"] == ["Lincoln", "Marathon", "Oneida"]
    assert "fox-valley" not in alert["areas"] and "county" in alert["areas"]
    assert alert["ends"] == "2026-12-12T06:00:00-06:00"


@pytest.mark.parametrize("name, expected", [
    ("I-39", {"I-39"}),
    ("US-51", {"US-51"}),
    ("WI-29", {"WI-29"}),
    ("WIS 29", {"WI-29"}),
    ("STH 22", {"WI-22"}),
    ("US 51", {"US-51"}),
    ("I-39/US 51", {"I-39", "US-51"}),
    ("I-39, I-90, I-94", {"I-39", "I-90", "I-94"}),
    ("I-39/90/94", {"I-39", "I-90", "I-94"}),
    ("US 12/18 EB", {"US-12", "US-18"}),
    ("US-10, WI-441", {"US-10", "WI-441"}),
    ("US-51-BR", {"US-51-BR"}),  # Business 51 is not US 51
    ("Bluemound Rd", set()),
    ("", set()),
])
def test_road_tokens(name, expected):
    assert roads.tokens(name) == expected


def test_camera_on_combined_roadway_matches_route(data):
    assert data["cameras"][0]["areas"] == ["county", "south"]


def test_unknown_event_type_raises():
    events = copy.deepcopy(sample.EVENTS)
    events[0]["EventType"] = "parade"
    with pytest.raises(ValueError, match="Unknown 511WI event type"):
        build(sample.WINTER, events, sample.CAMERAS, sample.NWS, now=sample.NOW)


def test_unknown_condition_raises():
    winter = copy.deepcopy(sample.WINTER)
    winter[0]["Overall Condition"] = "Slippery"
    with pytest.raises(ValueError, match="Unknown winter road condition"):
        build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)


def test_area_with_no_segments_raises():
    winter = [s for s in sample.WINTER if "US-10" not in s["RoadwayName"]]
    with pytest.raises(ValueError, match="fox-valley"):
        build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
