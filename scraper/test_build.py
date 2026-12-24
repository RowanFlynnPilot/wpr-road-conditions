import copy
import json
from datetime import datetime, timezone

import pytest

from . import polyline, roads, sample, schedule
from . import build as build_module
from .build import build


@pytest.fixture
def data():
    return build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)


def area(data, area_id):
    return next(a for a in data["areas"] if a["id"] == area_id)


def cards(areas):
    """An item's areas without the connector routes, which have no card."""
    from .config import LINKS
    links = {route.id for route in LINKS}
    return [a for a in areas if a not in links]


def test_polyline_round_trip():
    points = [(44.95914, -89.63012), (44.5, -89.5), (43.07295, -89.38669)]
    assert polyline.decode(polyline.encode(points)) == points


def test_simplify_drops_points_on_the_line_and_keeps_the_bends():
    straight = [(44.0, -89.0), (44.1, -89.0), (44.2, -89.00001), (44.3, -89.0)]
    assert polyline.simplify(straight, 0.00015) == [straight[0], straight[-1]]
    bend = [(44.0, -89.0), (44.1, -89.0), (44.1, -88.9)]
    assert polyline.simplify(bend, 0.00015) == bend
    assert polyline.simplify(bend[:2], 0.00015) == bend[:2]


# Tuesday, Dec 15, 2026, Central time.
def _central(hour, minute=0, day=15):
    return int(datetime(2026, 12, day, hour, minute, tzinfo=schedule.CENTRAL).timestamp())


OVERNIGHT = "Roadwork - Ramp Full Closure on US 10 EB at ON RAMP FROM COUNTY AP. Daily from 12/15/2026 to 12/16/2026, 08:30 PM - 04:00 AM, T, W"
WEEKDAYS = "Roadwork on WIS 29 EB. Daily from 11/30/2026 to 12/23/2026, 06:00 AM - 06:00 PM, M, T, W, Th, F (excluding Sun, Sat)"
WEEKLY = "Roadwork on I-39 NB. Weekly from 09/13/2026 to 12/18/2026, 10:00 PM Sun - 08:00 AM Fri"


def test_schedule_overnight_window_before_during_and_after():
    tonight = {"start": _central(20, 30), "end": _central(4, day=16)}
    assert schedule.window(OVERNIGHT, _central(14)) == tonight  # not yet
    assert schedule.window(OVERNIGHT, _central(23)) == tonight  # in effect
    assert schedule.window(OVERNIGHT, _central(2, day=16)) == tonight  # still, past midnight
    assert schedule.window(OVERNIGHT, _central(9, day=16)) == {"start": _central(20, 30, day=16), "end": _central(4, day=17)}
    assert schedule.window(OVERNIGHT, _central(9, day=17)) is None  # the last night has passed


def test_schedule_skips_excluded_days_and_reads_weekly_spans():
    # Saturday the 19th: the next weekday window is Monday the 21st.
    assert schedule.window(WEEKDAYS, _central(10, day=19)) == {"start": _central(6, day=21), "end": _central(18, day=21)}
    assert schedule.window(WEEKLY, _central(12)) == {"start": _central(22, day=13), "end": _central(8, day=18)}
    midnight = "Roadwork. Daily from 12/14/2026 to 12/19/2026, 08:00 PM - 11:59 PM, M, T, W, Sat (excluding Sun, Th, F)"
    assert schedule.window(midnight, _central(21)) == {"start": _central(20), "end": _central(0, day=16)}
    assert schedule.window("Roadwork - Mainline Left Lane Closed on WIS 29 EB", _central(12)) is None


def test_only_scheduled_events_carry_a_window(data):
    by_id = {e["id"]: e for e in data["events"]}
    assert by_id[501]["window"] is None  # a crash
    assert "window" in by_id[504]


def test_reach_leg_takes_only_the_part_of_a_stretch_inside_it():
    # WIS 29 from near Wausau to Abbotsford as one stretch: Marshfield leaves it at WIS 97.
    built = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    seg = next(s for s in built["segments"] if s["id"] == 6)
    assert "marshfield" in seg["areas"]
    winter = [s for s in sample.WINTER if s["Id"] != 6] + [sample._segment(
        6, "WI-29", "Marathon", "Partially Covered", "Slush", (44.945, -90.02), (44.95, -90.32), "County M to Clark Co. line")]
    built = build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    seg = next(s for s in built["segments"] if s["id"] == 6)
    assert "marshfield" in seg["areas"] and 0.1 < seg["share"]["marshfield"] < 0.35
    assert "medford" in seg["areas"] and "medford" not in seg["share"]  # Medford drives all of it
    marshfield, medford = area(built, "marshfield"), area(built, "medford")
    other = next(s for s in built["segments"] if s["id"] == 14)["miles"]  # WIS 97, also partially covered
    assert marshfield["miles"]["Partially Covered"] == pytest.approx(other + seg["miles"] * seg["share"]["marshfield"], abs=0.1)
    assert medford["miles"]["Partially Covered"] > seg["miles"]
    assert "_inside" not in seg
    span = next(s for s in marshfield["strip"]["spans"] if s["id"] == 6)
    stratford = marshfield["strip"]["stops"][1]["at"]
    assert span["to"] < stratford  # ends where the route turns south, not at Abbotsford


def test_weather_service_outage_still_builds_the_road_report():
    built = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, None, now=sample.NOW)
    assert built["alerts"] == [] and built["alertsAvailable"] is False
    assert len(built["segments"]) > 0 and area(built, "county")["alertCount"] == 0


def test_alerts_available_when_the_feed_answers(data):
    assert data["alertsAvailable"] is True


def test_travel_times_keep_fresh_marathon_links_worst_delay_first(full):
    assert [t["id"] for t in full["travelTimes"]] == ["9001", "9002"]  # stale and Milwaukee dropped
    assert full["travelTimes"][0] == {
        "id": "9001", "name": "US 51 SB WIS 29 West to WIS 29 East", "miles": 9.0,
        "minutes": 16, "usual": 9, "delay": 7, "updated": full["travelTimes"][0]["updated"],
    }
    assert abs(full["travelTimes"][0]["updated"] - (sample.NOW - 300)) <= 60


def test_notices_keep_this_region_and_statewide(full):
    assert [n["important"] for n in full["notices"]] == [True]
    statewide = build_module.build_notices([{"Message": " Plan  ahead. ", "Regions": [], "HighImportance": False}])
    assert statewide == [{"message": "Plan ahead.", "important": False}]
    # A WisDOT region name still passes, should the feed ever send one.
    named = build_module.build_notices([{"Message": "Ice.", "Regions": ["North Central Region"], "HighImportance": True}])
    assert named == [{"message": "Ice.", "important": True}]
    elsewhere = build_module.build_notices([{"Message": "Ramp closed.", "Regions": ["Dane", "Rock"], "HighImportance": False}])
    assert elsewhere == []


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
    assert cards(by_id[24]["areas"]) == ["region"]
    assert by_id[15]["areas"] == ["county", "region"]  # WIS 97 north of WIS 29: Marathon, on no route
    assert by_id[23]["county"] == "Wood"


def test_route_legs_follow_one_highway_then_another(data):
    by_id = {s["id"]: s for s in data["segments"]}
    # Marshfield: WIS 29 out of Wausau, then WIS 97 south. Not WIS 97 north to Athens.
    assert "marshfield" in by_id[6]["areas"] and "marshfield" in by_id[14]["areas"]
    assert "marshfield" not in by_id[15]["areas"]
    assert by_id[16]["areas"] == ["region", "rapids"] and by_id[17]["areas"] == ["region", "rapids"]
    assert by_id[12]["areas"] == ["county", "region", "antigo"] and cards(by_id[18]["areas"]) == ["region", "antigo"]
    assert by_id[19]["areas"] == ["region", "medford"] and by_id[20]["areas"] == ["region", "medford"]
    assert cards(by_id[21]["areas"]) == ["region", "rhinelander"] and cards(by_id[22]["areas"]) == ["region", "rhinelander"]


def test_leg_counties_keep_out_the_same_highway_elsewhere():
    winter = [*sample.WINTER, sample._segment(
        99, "WI-13", "Marathon", "Normal", "Wet", (44.95, -90.31), (45.05, -90.31), "invented")]
    built = build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    assert next(s for s in built["segments"] if s["id"] == 99)["areas"] == ["county", "region"]


def test_worst_condition_per_area(data):
    assert {a["id"]: a["worst"] for a in data["areas"] if a["group"] != "link"} == {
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
    assert (fox["closureCount"], fox["closedNowCount"] + fox["scheduledClosureCount"]) == (0, 1)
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
    assert "starts" in alert  # None when the Weather Service gives no onset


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


def test_unknown_event_type_is_kept_and_reported():
    events = copy.deepcopy(sample.EVENTS)
    events[0]["EventType"] = "parade"
    built = build(sample.WINTER, events, sample.CAMERAS, sample.NWS, now=sample.NOW)
    assert next(e for e in built["events"] if e["id"] == 501)["type"] == "parade"
    assert built["unknown"] == ["event type 'parade'"]


def test_unknown_condition_becomes_no_report_and_is_reported():
    winter = copy.deepcopy(sample.WINTER)
    winter[0]["Overall Condition"] = "Slippery"
    built = build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    assert next(s for s in built["segments"] if s["id"] == 1)["condition"] == "No Report"
    assert built["unknown"] == ["winter road condition 'Slippery'"]


def test_nothing_unknown_in_a_normal_pull(data):
    assert data["unknown"] == [] and data["inSeason"] is True


def test_area_with_no_segments_reads_no_report():
    winter = [s for s in sample.WINTER if "US-10" not in s["RoadwayName"]]
    built = build(winter, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)
    fox = area(built, "fox-valley")
    assert fox["worst"] == "No Report" and fox["updated"] is None and fox["strip"]["spans"] == []
    assert fox["closedNowCount"] + fox["scheduledClosureCount"] == 1  # its events still count


def test_off_season_with_no_winter_reports_still_builds(full):
    built = build([], sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW, extras=sample.EXTRAS)
    assert built["inSeason"] is False and built["segments"] == []
    assert {a["worst"] for a in built["areas"]} == {"No Report"}
    assert len(built["events"]) == len(full["events"]) and len(built["cameras"]) == len(full["cameras"])
    assert built["outlook"] and built["current"]


def test_scheduled_closure_in_effect_is_counted_as_closed_now(data):
    # The sample US 10 ramp closure runs all day today.
    fox = area(data, "fox-valley")
    assert fox["closedNowCount"] == 1 and fox["scheduledClosureCount"] == 0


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
    assert all(44 < s["lat"] < 46.5 and -91 < s["lon"] < -88 for s in strip["stops"])  # the map labels them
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


def test_snow_reports_keep_the_latest_measured_snow_near_the_routes(full):
    reports = full["snowReports"]
    assert [(r["place"], r["inches"], r["source"]) for r in reports] == [
        ("Merrill", 6.2, "CoCoRaHS"), ("2 N Wausau", 4.5, "Trained Spotter"),
    ]
    assert reports[0]["at"] == sample.NOW - 7200
    assert build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=sample.NOW)["snowReports"] == []


def test_stations_keep_only_fresh_ones_near_coverage(full):
    by_id = {s["id"]: s for s in full["stations"]}
    assert set(by_id) == {"WI117", "WI058"}  # Theresa is far away, Lake DuBay is a day old
    assert by_id["WI117"]["areas"] == [
        "county", "region", "south", "north", "west", "east", "marshfield", "rapids", "antigo", "medford", "rhinelander",
    ]
    assert cards(by_id["WI058"]["areas"]) == ["region", "north"]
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
    # A shape change (a missing field), unlike an unknown value, still stops the run.
    winter = copy.deepcopy(sample.WINTER)
    del winter[0]["EncodedPolyline"]
    with pytest.raises(KeyError):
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


def test_trend_compares_with_the_snapshot_about_an_hour_old():
    from .build import trend
    now = 10_000
    def run(then, current, age=3600):
        return trend([{"t": now - age, "areas": {"north": then}}, {"t": now, "areas": {"north": current}}], "north", now)
    assert run([1, 10.0], [2, 10.0]) == "worse"       # a worse condition appeared
    assert run([3, 30.0], [1, 30.0]) == "better"
    assert run([1, 10.0], [1, 30.0]) == "worse"       # same worst condition, many more miles of it
    assert run([1, 30.0], [1, 8.0]) == "better"
    assert run([1, 30.0], [1, 32.0]) is None          # noise
    assert run([None, 0.0], [1, 30.0]) is None        # no report an hour ago: nothing to compare
    assert run([1, 10.0], [2, 10.0], age=600) is None  # ten minutes is not a trend
    assert trend([{"t": now, "areas": {"north": [1, 5.0]}}], "north", now) is None  # first run


NOW = sample.NOW


def test_history_carries_two_hours_and_ends_with_this_run():
    first = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=NOW, extras=sample.EXTRAS)
    assert len(first["history"]) == 1 and all(a["trend"] is None for a in first["areas"])
    old = {"history": [{"t": NOW - 3 * 3600, "areas": {}}, *first["history"]]}
    later = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=NOW + 600, extras={**sample.EXTRAS, "previous": old})
    assert [e["t"] for e in later["history"]] == [NOW, NOW + 600]
    assert later["history"][-1]["areas"]["north"][0] == 3  # travel not advised


def test_a_route_without_cameras_borrows_the_nearest():
    from .build import nearby_cameras
    from .config import ROUTES
    route = next(r for r in ROUTES if r.id == "antigo")
    end = route.stops[-1]
    def camera(cid, lat, lon, areas=()):
        return {"id": cid, "lat": lat, "lon": lon, "areas": list(areas)}
    cameras = [
        camera(1, end.lat + 0.05, end.lon),    # about 3.5 miles off the route
        camera(2, end.lat, end.lon),           # on it
        camera(3, end.lat + 1.0, end.lon),     # about 69 miles away: too far to be any use
    ]
    assert nearby_cameras(route, cameras) == [2, 1]
    # A route with a camera of its own borrows nothing.
    assert nearby_cameras(route, [*cameras, camera(4, end.lat, end.lon, ["antigo"])]) == []
    data = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=NOW, extras=sample.EXTRAS)
    assert all(isinstance(a["nearbyCameras"], list) for a in data["areas"])


def test_every_route_town_has_an_hourly_forecast_for_the_picker_and_planner():
    data = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=NOW, extras=sample.EXTRAS)
    towns = {stop["name"] for a in data["areas"] if a["strip"] for stop in a["strip"]["stops"]}
    assert data["outlooks"]["Wausau"] == data["outlook"]
    assert set(data["outlooks"]) <= towns and len(data["outlooks"]) >= 4
    without = build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=NOW)
    assert without["outlooks"] == {} and without["outlook"] is None


def test_connectors_join_route_towns_and_have_no_card(data):
    from .config import CARD_ROUTES, LINKS, REGION_COUNTIES
    towns = {stop.name for route in CARD_ROUTES for stop in route.stops}
    for link in LINKS:
        assert {stop.name for stop in link.stops} <= towns, link.id
        assert set(link.counties) <= set(REGION_COUNTIES), link.id  # no highway the region does not already carry
        assert all(leg.counties for leg in link.legs), link.id
    by_id = {a["id"]: a for a in data["areas"]}
    assert all(by_id[link.id]["group"] == "link" and by_id[link.id]["strip"] for link in LINKS)
    assert [a["id"] for a in data["areas"] if a["group"] != "link"][:2] == ["county", "region"]
    # US 45 south of Antigo is on the Wausau-Antigo card and on the Antigo-Wittenberg connector.
    segment = next(s for s in data["segments"] if s["id"] == 18)
    assert "antigo" in segment["areas"] and "antigo-wittenberg" in segment["areas"]


def test_a_reach_leg_takes_only_the_part_inside_its_box_and_publishes_that_shape(data):
    # WIS 29 from County M to the Clark County line: Marshfield leaves it a few miles in.
    partly = [s for s in data["segments"] if s["parts"]]
    assert partly, "the sample has a stretch a route drives only part of"
    for seg in partly:
        for route_id, lines in seg["parts"].items():
            assert route_id in seg["areas"] and seg["share"][route_id] < 0.97
            assert all(len(line) > 1 for line in lines)
            whole = sum(len(line) for line in seg["lines"])
            assert sum(len(line) for line in lines) <= whole
    assert all("_inside" not in s for s in data["segments"])


def test_history_keeps_each_stretch_condition_for_trip_trends(data):
    latest = data["history"][-1]
    assert set(latest["segments"]) == {str(s["id"]) for s in data["segments"]}
    assert set(latest["segments"].values()) <= {-1, 0, 1, 2, 3}
    # Carried forward by the next run, which reads this one back.
    later = build_module.build_history(data, data["areas"], data["generatedAt"] + 600, data["segments"])
    assert later[-2]["segments"] == latest["segments"]


def test_rehearsals_turn_a_normal_pull_into_a_storm_and_an_off_season():
    from .rehearse import rehearse

    now = sample.NOW
    published = build_module.build(sample.WINTER, sample.EVENTS, sample.CAMERAS, sample.NWS, now=now, extras=sample.EXTRAS)
    before = json.dumps(published)

    storm = rehearse(published, "storm", now + 600)
    assert [alert["event"] for alert in storm["alerts"]] == ["Winter Storm Warning"]
    north = next(area for area in storm["areas"] if area["id"] == "north")
    assert north["worst"] == "Travel Not Advised" and north["trend"] == "worse"
    assert {990001, 990002, 990003} <= {event["id"] for event in storm["events"]}
    assert all("_inside" not in segment for segment in storm["segments"])

    quiet = rehearse(published, "offseason", now + 600)
    assert quiet["inSeason"] is False and quiet["segments"] == []
    assert {area["worst"] for area in quiet["areas"]} == {"No Report"}
    assert all(area["strip"] is None or area["strip"]["spans"] == [] for area in quiet["areas"])

    assert json.dumps(published) == before  # the input is left alone


def test_history_keeps_a_day_thinned_to_half_hours_after_two():
    now = 1_800_000_000
    runs = [{"t": now - age, "areas": {"north": [1, 5.0]}, "segments": {"4": 1}} for age in range(600, 26 * 3600, 600)]
    history = build_module.build_history({"history": runs}, [], now, [])
    ages = [now - entry["t"] for entry in history[:-1]]
    assert max(ages) <= 24 * 3600
    recent = [entry for entry in history[:-1] if now - entry["t"] <= 2 * 3600]
    older = [entry for entry in history[:-1] if now - entry["t"] > 2 * 3600]
    assert len(recent) == 12 and all(entry["areas"] for entry in recent)
    assert 42 <= len(older) <= 45 and all(entry["areas"] == {} and entry["segments"] for entry in older)
    assert ages == sorted(ages, reverse=True)
    # A second pass over its own output drops nothing more within the day.
    again = build_module.build_history({"history": history[:-1]}, [], now, [])
    assert len(again) == len(history)


def test_incidents_are_carried_for_a_day_and_never_counted_twice():
    from scraper.build import build_incidents
    crash = {"id": 7, "planned": False, "fullClosure": False, "type": "accidentsAndIncidents", "roadway": "US-51", "county": "Marathon"}
    work = {"id": 8, "planned": True, "fullClosure": True, "type": "closures", "roadway": "WI-29", "county": "Marathon"}
    first = build_incidents(None, [crash, work], 1_000_000)
    assert [item["id"] for item in first["items"]] == [7] and first["since"] == 1_000_000
    closed = {"id": 9, "planned": False, "fullClosure": True, "type": "closures", "roadway": "WI-52", "county": None}
    later = build_incidents({"incidents": first}, [crash, closed], 1_000_600)
    assert [(item["id"], item["t"], item["kind"]) for item in later["items"]] == [(7, 1_000_000, "crash"), (9, 1_000_600, "closure")]
    # A day on, the first crash has aged out and the log reaches back one day, no further.
    aged = build_incidents({"incidents": later}, [], 1_000_000 + 86_400 + 60)
    assert [item["id"] for item in aged["items"]] == [9] and aged["since"] == 1_000_060


def test_snow_odds_take_the_highest_band_a_town_sits_in_and_carry_forward():
    from scraper.build import build_snow_odds
    from scraper.config import WAUSAU
    def square(half):
        x, y = WAUSAU.lon, WAUSAU.lat
        return [[[x - half, y - half], [x - half, y + half], [x + half, y + half], [x + half, y - half], [x - half, y - half]]]
    def layer(*features):
        return {"features": [
            {"attributes": {"outlook": outlook, "start_time": "2026-12-18 00:00:00", "end_time": "2026-12-19 00:00:00"}, "geometry": {"rings": rings}}
            for outlook, rings in features
        ]}
    raw = {(day, inches): layer() for day in (1, 2, 3) for inches in (4, 8, 12)}
    raw[(1, 4)] = layer(("Slight (10-39%)", square(3)), ("Moderate (40-69%)", square(0.2)))
    raw[(1, 8)] = layer(("Slight (10-39%)", square(0.2)))
    odds = build_snow_odds(raw, None, 5_000)
    assert odds["fetched"] == 5_000
    assert odds["towns"]["Wausau"] == [{"start": 1797552000, "end": 1797638400, "odds": {"4": "moderate", "8": "slight"}}]
    # A far town sits in the wide slight area only.
    assert odds["towns"]["Green Bay"][0]["odds"] == {"4": "slight"}
    # No fetch this run: the last run's is kept, until it is half a day old.
    assert build_snow_odds(None, {"snowOdds": odds}, 5_000 + 3600) == odds
    assert build_snow_odds(None, {"snowOdds": odds}, 5_000 + 13 * 3600) is None


def test_storm_outlook_takes_the_highest_contour_and_carries_forward():
    from scraper.build import build_storm_outlook
    from scraper.config import WAUSAU

    def square(half):
        lon, lat = WAUSAU.lon, WAUSAU.lat
        return {"rings": [[[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half], [lon - half, lat + half], [lon - half, lat - half]]]}

    def contour(percent, half, valid="12Z Wed Dec 23 2026"):
        return {"attributes": {"outlook": f"{percent}% Probability of Exceeding Warning Criteria", "valid_time": valid}, "geometry": square(half)}

    nothing = {"features": [{"attributes": {"outlook": "<10% Probability of Exceeding Warning Criteria", "valid_time": "12Z Thu Dec 24 2026"}}]}
    raw = {
        ("snow", 1): {"features": [contour(10, 3.0), contour(30, 0.2)]},
        ("ice", 1): {"features": [contour(10, 0.2)]},
        ("snow", 2): nothing,
    }
    outlook = build_storm_outlook(raw, None, 5_000)
    end = 1798027200  # 12Z Dec 23, 2026
    assert outlook["fetched"] == 5_000
    assert outlook["through"] == end + 86400
    assert outlook["towns"]["Wausau"] == [{"start": end - 86400, "end": end, "snow": 30, "ice": 10}]
    assert outlook["towns"]["Green Bay"] == [{"start": end - 86400, "end": end, "snow": 10}]
    assert build_storm_outlook(None, {"stormOutlook": outlook}, 5_000 + 3600) == outlook
    assert build_storm_outlook(None, {"stormOutlook": outlook}, 5_000 + 13 * 3600) is None


def test_key_messages_are_read_from_a_discussion_and_carried_forward():
    from scraper.build import build_forecasters
    from scraper.weather import key_messages

    text = """
000
FXUS63 KGRB 222330
AFDGRB

Area Forecast Discussion
National Weather Service Green Bay WI

KEY MESSAGES...

- Light snow will continue into Thursday with 1 to 3 inches expected
  north and west of the Fox Valley.

- Quiet weather is expected from
  Saturday through Tuesday.

&&

.DISCUSSION...
- not a key message
"""
    assert key_messages(text, 6) == [
        "Light snow will continue into Thursday with 1 to 3 inches expected north and west of the Fox Valley.",
        "Quiet weather is expected from Saturday through Tuesday.",
    ]
    assert key_messages(text, 1) == ["Light snow will continue into Thursday with 1 to 3 inches expected north and west of the Fox Valley."]
    assert key_messages("No such section here.", 6) == []

    now = 1798020000
    raw = {"GRB": {"issued": "2026-12-22T23:30:00+00:00", "text": text}, "ARX": {"issued": "2026-12-22T23:30:00+00:00", "text": "nothing"}}
    built = build_forecasters(raw, None, now)
    assert built["fetched"] == now
    assert list(built["offices"]) == ["GRB"]
    assert built["offices"]["GRB"]["name"] == "Green Bay" and len(built["offices"]["GRB"]["items"]) == 2
    assert built["towns"]["Wausau"] == "GRB" and "Thorp" not in built["towns"]
    assert build_forecasters(None, {"forecasters": built}, now + 1800) == built
    assert build_forecasters(None, {"forecasters": built}, now + 19 * 3600) is None
    assert build_forecasters({"ARX": raw["ARX"]}, None, now) is None


def test_ice_odds_sit_beside_the_snow_odds():
    from scraper.build import build_snow_odds
    from scraper.config import WAUSAU

    lon, lat = WAUSAU.lon, WAUSAU.lat
    box = {"rings": [[[lon - 1, lat - 1], [lon + 1, lat - 1], [lon + 1, lat + 1], [lon - 1, lat + 1], [lon - 1, lat - 1]]]}
    times = {"start_time": "2026-12-23 00:00:00", "end_time": "2026-12-24 00:00:00"}
    raw = {
        (1, 4): {"features": [{"attributes": {"outlook": "Moderate (40-69%)", **times}, "geometry": box}]},
        (1, "ice"): {"features": [
            {"attributes": {"outlook": "Less than 10 percent", **times}, "geometry": box},
            {"attributes": {"outlook": "Slight (10-39%)", **times}, "geometry": box},
        ]},
    }
    assert build_snow_odds(raw, None, 5_000)["towns"]["Wausau"][0]["odds"] == {"4": "moderate", "ice": "slight"}


def test_week_ahead_takes_the_highest_contour_per_day_and_carries_forward():
    from scraper.build import build_week_ahead
    from scraper.config import WAUSAU

    def contour(percent, half, valid="12Z 2026/12/24"):
        lon, lat = WAUSAU.lon, WAUSAU.lat
        ring = [[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half], [lon - half, lat + half], [lon - half, lat - half]]
        return {"attributes": {"prob": float(percent), "validend": valid}, "geometry": {"rings": [ring]}}

    raw = {
        "layers": {
            "minor": {"features": [contour(5, 5.0), contour(20, 3.0), contour(50, 0.2), contour(30, 0.2, "12Z 2026/12/27")]},
            "moderate": {"features": [contour(5, 0.2)]},  # under ten percent: not shown
            "blowing": {"features": [contour(10, 0.2)]},
        },
        "days": {"features": [{"attributes": {"validend": day}} for day in ("12Z 2026/12/24", "12Z 2026/12/30", "bad")]},
    }
    week = build_week_ahead(raw, None, 5_000)
    end = 1798113600  # 12Z Dec 24, 2026
    assert week["fetched"] == 5_000
    assert week["through"] == end + 6 * 86400
    assert week["towns"]["Wausau"] == [
        {"start": end - 86400, "end": end, "minor": 50, "blowing": 10},
        {"start": end + 2 * 86400, "end": end + 3 * 86400, "minor": 30},
    ]
    assert week["towns"]["Green Bay"] == [{"start": end - 86400, "end": end, "minor": 20}]
    assert build_week_ahead(None, {"weekAhead": week}, 5_000 + 3600) == week
    assert build_week_ahead(None, {"weekAhead": week}, 5_000 + 13 * 3600) is None


def test_outages_count_only_customers_in_the_ten_counties():
    from scraper.build import build_outages

    def event(lat, slices, **more):
        return {"Latitude": lat, "Longitude": -89.6, "OffTime": "Dec 23, 7:22 p.m.", "ETR": "Dec 23, 10:00 p.m.", "CrewStatus": "On the way",
                "Cause": "Tree  contact", "Slices": [{"AffectedCusts": n, "City": city, "County": county} for n, city, county in slices], **more}

    outages = build_outages([
        event(44.9, [(40, "wausau", "marathon"), (12, "merrill", "lincoln")]),
        event(45.0, [(300, "peshtigo", "marinette")]),          # outside the ten counties
        event(44.5, [(7, "stevens point", "portage"), (90, "green bay", "brown")]),
        event(None, [(5, "wausau", "marathon")]),                # no point to pin
    ], 9_000)
    assert outages["customers"] == 59
    assert outages["counties"] == {"Marathon": 40, "Lincoln": 12, "Portage": 7}
    assert [item["customers"] for item in outages["items"]] == [52, 7]
    assert outages["items"][0] == {
        "lat": 44.9, "lon": -89.6, "customers": 52, "county": "Marathon", "places": ["Wausau", "Merrill"],
        "cause": "Tree contact", "crew": "On the way", "since": "Dec 23, 7:22 p.m.", "restore": "Dec 23, 10:00 p.m.",
    }
    assert build_outages([], 9_000)["customers"] == 0
