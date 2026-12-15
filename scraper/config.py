"""Coverage: Marathon County plus the travel corridors out of Wausau.

A route claims a segment, event or camera when its roadway name contains one
of the route's `roadways` tokens (see roads.py) AND it sits inside `bbox`
(south, west, north, east). `counties` decides which NWS alerts attach.

Road names and boxes were checked against a real 511WI pull on Dec 15, 2026.
The build raises if an area matches zero segments.
"""
from dataclasses import dataclass

HOME_COUNTY = "Marathon"
HOME_ID = "county"
HOME_LABEL = "Marathon County"
HOME_VIA = "All reported highways"


@dataclass(frozen=True)
class Route:
    id: str
    label: str
    via: str
    roadways: tuple[str, ...]
    bbox: tuple[float, float, float, float]
    counties: tuple[str, ...]


ROUTES = (
    Route(
        id="south",
        label="South to Stevens Point and Madison",
        via="I-39",
        # I-39 only: south of Portage, "US-51" is the separate two-lane highway.
        roadways=("I-39",),
        bbox=(43.05, -89.80, 44.95, -89.20),
        counties=("Marathon", "Portage", "Waushara", "Marquette", "Columbia", "Dane"),
    ),
    Route(
        id="north",
        label="North to Merrill and Minocqua",
        via="US 51",
        # Starts at the WIS 29 interchange, where I-39 ends and the road is US 51 alone.
        roadways=("US-51",),
        bbox=(44.92, -89.95, 45.90, -89.40),
        counties=("Marathon", "Lincoln", "Oneida"),
    ),
    Route(
        id="west",
        label="West to Eau Claire and the Twin Cities",
        via="WIS 29",
        roadways=("WI-29",),
        bbox=(44.70, -91.50, 45.05, -89.66),
        counties=("Marathon", "Clark", "Chippewa"),
    ),
    Route(
        id="east",
        label="East to Green Bay",
        via="WIS 29",
        roadways=("WI-29",),
        bbox=(44.50, -89.66, 45.00, -88.00),
        counties=("Marathon", "Shawano", "Brown"),
    ),
    Route(
        id="fox-valley",
        label="Stevens Point to Appleton",
        via="US 10",
        roadways=("US-10",),
        bbox=(44.20, -89.60, 44.60, -88.40),
        counties=("Portage", "Waupaca", "Outagamie", "Winnebago"),
    ),
)

# (id, label, via, counties) for every card on the page, county first.
AREAS = (
    (HOME_ID, HOME_LABEL, HOME_VIA, (HOME_COUNTY,)),
    *((r.id, r.label, r.via, r.counties) for r in ROUTES),
)

# NWS alerts carry SAME codes ("0" + state FIPS + county FIPS). Matching on these
# is exact; the alert's free-text area description is not.
COUNTY_SAME = {
    "Brown": "055009",
    "Chippewa": "055017",
    "Clark": "055019",
    "Columbia": "055021",
    "Dane": "055025",
    "Lincoln": "055069",
    "Marathon": "055073",
    "Marquette": "055077",
    "Oneida": "055085",
    "Outagamie": "055087",
    "Portage": "055097",
    "Shawano": "055115",
    "Waupaca": "055135",
    "Waushara": "055137",
    "Winnebago": "055139",
}

# Worst last. "No Report" is tracked but never counts as the worst condition.
CONDITIONS = ("Normal", "Partially Covered", "Completely Covered", "Travel Not Advised")
NO_REPORT = "No Report"

# 511WI's docs list three event types; a real pull also returned "specialEvents".
EVENT_TYPES = frozenset({"accidentsAndIncidents", "closures", "roadwork", "specialEvents"})

WINTER_ALERTS = frozenset({
    "Winter Storm Warning",
    "Winter Storm Watch",
    "Winter Weather Advisory",
    "Blizzard Warning",
    "Ice Storm Warning",
    "Snow Squall Warning",
    "Lake Effect Snow Warning",
    "Freezing Fog Advisory",
    "Extreme Cold Warning",
    "Extreme Cold Watch",
    "Cold Weather Advisory",
})
