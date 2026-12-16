import copy
from datetime import datetime, timezone

import pytest

from . import polyline, roads, sample
from . import build as build_module
from .build import build


@pytest.fixture
def data():
    return build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)


def area(data, area_id):
    return next(a for a in data["areas"] if a["id"] == area_id)


def test_polyline_round_trip():
    points = [(44.95914, -89.63012), (44.5, -89.5), (43.07295, -89.38669)]
    assert polyline.decode(polyline.encode(points)) == points


def test_simplify_drops_points_on_the_line_and_keeps_the_bends():
    straight = [(44.0, -89.0), (44.1, -89.0), (44.2, -89.00001), (44.3, -89.0)]
    assert polyline.simplify(straight, 0.00015) == [straight[0], straight[-1]]
    bend = [(44.0, -89.0), (44.1, -89.0), (44.1, -88.9)]
    assert polyline.simplify(bend, 0.00015) == bend
    assert polyline.simplify(bend[:2], 0.00015) == bend[:2]


def test_areas_carry_their_card_group(data):
    groups = {a["id"]: a["group"] for a in data["areas"]}
    assert groups["county"] == groups["region"] == "area"
    assert groups["marshfield"] == "near" and groups["south"] == "far"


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
    assert by_id[1]["areas"] == ["county", "region", "south", "rapids"]
    assert by_id[2]["areas"] == ["region", "south"]
    assert by_id[3]["areas"] == ["south"]  # Waushara County: on a route, outside the region


def test_region_takes_every_highway_in_its_counties(data):
    by_id = {s["id"]: s for s in data["segments"]}
    assert by_id[23]["areas"] == ["region"]  # WIS 54 in Wood County is on no route
    assert by_id[24]["areas"] == ["region"]
    assert by_id[15]["areas"] == ["county", "region"]  # WIS 97 north of WIS 29: Marathon, on no route
    assert by_id[23]["county"] == "Wood"


def test_route_legs_follow_one_highway_then_another(data):
    by_id = {s["id"]: s for s in data["segments"]}
    # Marshfield: WIS 29 out of Wausau, then WIS 97 south. Not WIS 97 north to Athens.
    assert "marshfield" in by_id[6]["areas"] and "marshfield" in by_id[14]["areas"]
    assert "marshfield" not in by_id[15]["areas"]
    assert by_id[16]["areas"] == ["region", "rapids"] and by_id[17]["areas"] == ["region", "rapids"]
    assert by_id[12]["areas"] == ["county", "region", "antigo"] and by_id[18]["areas"] == ["region", "antigo"]
    assert by_id[19]["areas"] == ["region", "medford"] and by_id[20]["areas"] == ["region", "medford"]
    assert by_id[21]["areas"] == ["region", "rhinelander"] and by_id[22]["areas"] == ["region", "rhinelander"]


def test_leg_counties_keep_out_the_same_highway_elsewhere():
    winter = [*sample.WINTER, sample._segment(
        99, "WI-13", "Marathon", "Normal", "Wet", (44.95, -90.31), (45.05, -90.31), "invented")]
    built = build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    assert next(s for s in built["segments"] if s["id"] == 99)["areas"] == ["county", "region"]


def test_worst_condition_per_area(data):
    assert {a["id"]: a["worst"] for a in data["areas"]} == {
        "county": "Completely Covered",
        "region": "Travel Not Advised",
        "south": "Partially Covered",
        "north": "Travel Not Advised",
        "west": "Partially Covered",
        "east": "Normal",  # "No Report" miles never count as worst
        "marshfield": "Partially Covered",
        "rapids": "Partially Covered",
        "antigo": "Completely Covered",
        "medford": "Partially Covered",
        "rhinelander": "Travel Not Advised",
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
    assert data["cameras"][0]["areas"] == ["county", "region", "south", "rapids"]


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


# --- Optional sources -------------------------------------------------------


@pytest.fixture
def full():
    return build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW, extras=sample.EXTRAS)


def test_page_builds_without_any_optional_source(data):
    assert data["outlook"] is None and data["current"] is None
    assert data["stations"] == [] and data["signs"] == [] and data["impact"] == []
    assert area(data, "county")["strip"] is None
    assert all(stop["forecast"] is None for stop in area(data, "north")["strip"]["stops"])


def test_outlook_starts_this_hour_and_spreads_snow(full):
    hours = full["outlook"]
    assert len(hours) == 36
    assert hours[0]["t"] == sample.NOW // 3600 * 3600
    assert hours[0]["wx"] == "snow" and hours[0]["snow"] == pytest.approx(0.52)
    assert hours[0]["temp"] == 27 and hours[0]["feels"] == 18
    assert hours[0]["gust"] == 34 and hours[0]["vis"] == 1.0
    assert hours[-1]["snow"] == 0 and hours[-1]["wx"] == "clear"


def test_nws_interval_expansion():
    from . import weather
    grid = {"x": {"values": [
        {"validTime": "2026-12-15T18:00:00+00:00/PT6H", "value": 12.0},
        {"validTime": "2026-12-16T00:00:00+00:00/P1DT2H", "value": None},
    ]}}
    spread = weather._hourly(grid, "x", spread=True)
    assert len(spread) == 6 + 26
    assert spread[1797357600] == 2.0 and spread[1797357600 + 5 * 3600] == 2.0
    assert weather._hourly(grid, "x")[1797357600] == 12.0


def test_sun_times_for_wausau_in_december():
    from datetime import datetime, timezone
    from . import weather
    rise, sset = weather.sun_times(datetime(2026, 12, 15), 44.9591, -89.6301)
    local = lambda ts: datetime.fromtimestamp(ts - 6 * 3600, timezone.utc).strftime("%H:%M")
    assert "07:25" <= local(rise) <= "07:35"  # published: 7:30 a.m.
    assert "16:10" <= local(sset) <= "16:20"  # published: 4:14 p.m.


def test_strip_orders_stops_and_places_segments(full):
    strip = area(full, "north")["strip"]
    assert [s["name"] for s in strip["stops"]] == ["Wausau", "Merrill", "Tomahawk", "Minocqua"]
    ats = [s["at"] for s in strip["stops"]]
    assert ats[0] == 0 and ats[-1] == 1 and ats == sorted(ats)
    near, far = strip["spans"]
    assert near["condition"] == "Completely Covered" and far["condition"] == "Travel Not Advised"
    assert near["from"] < near["to"] <= far["from"] + 0.01 < far["to"] <= 1
    assert {(m["kind"], m["id"]) for m in strip["marks"]} == {("event", 501), ("event", 504)}
    assert strip["stops"][-1]["forecast"]["snow"] == pytest.approx(9.5, abs=0.1)
    assert strip["stops"][-1]["forecast"]["snowStart"] == sample.NOW // 3600 * 3600


def test_stops_with_no_snow_have_no_start(full):
    madison = area(full, "south")["strip"]["stops"][-1]
    assert madison["name"] == "Madison"
    assert madison["forecast"]["snow"] == 0 and madison["forecast"]["snowStart"] is None


def test_current_observation_is_converted(full):
    assert full["current"]["temp"] == 27 and full["current"]["feels"] == 15
    assert full["current"]["wind"] == 17 and full["current"]["gust"] == 32
    assert full["current"]["vis"] == 1.5 and full["current"]["text"] == "Light Snow"


def test_observation_without_temperature_is_dropped():
    from . import weather
    obs = copy.deepcopy(sample.EXTRAS["observation"])
    obs["properties"]["temperature"]["value"] = None
    assert weather.build_current(obs) is None


def test_station_far_from_the_other_readings_is_dropped():
    stamp = datetime.fromtimestamp(sample.NOW - 600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    reading = lambda station, temp: {
        "station": station, "name": f"Station {station}", "county": "Marathon", "lat": 44.9, "lon": -89.6,
        "tmpf": temp, "scond0": "Moist", "vsby": None, "utc_valid": stamp,
    }
    raw = {"data": [reading("A", 18), reading("B", 22), reading("C", 25), reading("BROKEN", 98)]}
    assert [s["id"] for s in build_module.build_stations(raw, sample.NOW)] == ["A", "B", "C"]
    # Two stations cannot outvote each other.
    assert len(build_module.build_stations({"data": raw["data"][2:]}, sample.NOW)) == 2


def test_stations_keep_only_fresh_ones_near_coverage(full):
    by_id = {s["id"]: s for s in full["stations"]}
    assert set(by_id) == {"WI117", "WI058"}  # Theresa is far away, Lake DuBay is a day old
    assert by_id["WI117"]["areas"] == [
        "county", "region", "south", "north", "west", "east", "marshfield", "rapids", "antigo", "medford", "rhinelander",
    ]
    assert by_id["WI058"]["areas"] == ["region", "north"]
    assert by_id["WI117"]["name"] == "I-39 @ CTH N Wausau" and by_id["WI117"]["temp"] == 26


def test_signs_drop_blank_and_filler_and_split_lines(full):
    by_id = {s["id"]: s for s in full["signs"]}
    assert set(by_id) == {"NC--101", "NC--102"}
    assert by_id["NC--101"]["pages"] == [["WINTER STORM WARNING", "REDUCE SPEED", "ALLOW EXTRA TIME"]]
    assert by_id["NC--102"]["pages"] == [["CRASH AHEAD", "RIGHT LANE BLOCKED"]]
    assert by_id["NC--102"]["areas"] == ["county", "region", "north", "rhinelander"]


def test_impact_lists_only_days_with_impact(full):
    assert full["impact"] == [{"day": 1, "level": "Moderate Impacts"}, {"day": 2, "level": "Minor Impacts"}]


def test_a_broken_optional_source_is_dropped_not_fatal(capsys):
    from .fetch import build_safely
    required = {"winter": sample.WINTER, "events": sample.EVENTS, "cameras": sample.CAMERAS, "nws": sample.NWS}
    extras = dict(sample.EXTRAS, signs=[{"Unexpected": True}])
    built = build_safely(required, extras, now=sample.NOW)
    assert built["signs"] == [] and len(built["outlook"]) == 36
    assert "Optional source signs dropped" in capsys.readouterr().out


def test_a_broken_required_source_is_still_fatal():
    from .fetch import build_safely
    winter = copy.deepcopy(sample.WINTER)
    winter[0]["Overall Condition"] = "Slippery"
    with pytest.raises(ValueError, match="Unknown winter road condition"):
        build_safely({"winter": winter, "events": sample.EVENTS, "cameras": sample.CAMERAS, "nws": sample.NWS}, {}, now=sample.NOW)


def test_camera_carries_its_live_stream():
    built = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW,
                  extras={"streams": sample.EXTRAS["streams"]})
    assert built["cameras"][0]["videoUrl"] == "https://cctv1.dot.wi.gov/rtplive/CCTV-37-0004/playlist.m3u8"


def test_camera_without_stream_listing_has_no_video():
    built = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    assert built["cameras"][0]["videoUrl"] is None


@pytest.mark.parametrize("image", [
    sample._image(901, "http://cctv1.dot.wi.gov/rtplive/CCTV-37-0004/playlist.m3u8"),  # not https
    sample._image(901, "https://example.com/rtplive/x/playlist.m3u8"),  # not WisDOT's
    sample._image(901, "https://cctv1.dot.wi.gov/rtplive/x/playlist.m3u8?next=javascript:1"),
    sample._image(901, sample._STREAM, videoDisabled=True),
    sample._image(901, sample._STREAM, isVideoAuthRequired=True),
    sample._image(901, sample._STREAM, videoType="video/mp4"),
    sample._image(901, None),
])
def test_stream_left_out_unless_it_is_an_open_wisdot_hls_stream(image):
    built = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW,
                  extras={"streams": [{"id": 1, "images": [image]}]})
    assert built["cameras"][0]["videoUrl"] is None
