"""Coverage: Marathon County plus the travel corridors out of Wausau.

A route claims a segment, event or camera when its roadway name contains one
of the route's `roadways` tokens (see roads.py) AND it sits inside `bbox`
(south, west, north, east). `counties` decides which NWS alerts attach.

Road names and boxes were checked against a real 511WI pull on Dec 15, 2026.
The build raises if an area matches zero segments.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Stop:
    """A town on a route: a tick on the route strip and an NWS forecast point.

    `grid` is the NWS forecast grid cell ("office/x,y") for lat/lon. Cells were
    resolved from api.weather.gov/points on Dec 15, 2026; `python -m scraper.probe`
    re-checks them.
    """
    name: str
    lat: float
    lon: float
    grid: str


WAUSAU = Stop("Wausau", 44.9591, -89.6301, "GRB/25,50")
STEVENS_POINT = Stop("Stevens Point", 44.5236, -89.5746, "GRB/27,30")

HOME_COUNTY = "Marathon"
HOME_ID = "county"
HOME_LABEL = "Marathon County"
HOME_VIA = "All highways"


@dataclass(frozen=True)
class Route:
    id: str
    label: str
    via: str
    roadways: tuple[str, ...]
    bbox: tuple[float, float, float, float]
    counties: tuple[str, ...]
    # In travel order. The straight lines between them are the route's "axis":
    # segments, events and cameras are placed on the strip by projecting onto it.
    stops: tuple[Stop, ...]


ROUTES = (
    Route(
        id="south",
        label="South to Stevens Point and Madison",
        via="I-39",
        # I-39 only: south of Portage, "US-51" is the separate two-lane highway.
        roadways=("I-39",),
        bbox=(43.05, -89.80, 44.95, -89.20),
        counties=("Marathon", "Portage", "Waushara", "Marquette", "Columbia", "Dane"),
        stops=(WAUSAU, STEVENS_POINT, Stop("Portage", 43.5391, -89.4626, "MKX/35,86"), Stop("Madison", 43.0731, -89.4012, "MKX/38,64")),
    ),
    Route(
        id="north",
        label="North to Merrill and Minocqua",
        via="US 51",
        # Starts at the WIS 29 interchange, where I-39 ends and the road is US 51 alone.
        roadways=("US-51",),
        bbox=(44.92, -89.95, 45.90, -89.40),
        counties=("Marathon", "Lincoln", "Oneida"),
        stops=(WAUSAU, Stop("Merrill", 45.1805, -89.6835, "GRB/23,61"), Stop("Tomahawk", 45.4711, -89.7299, "GRB/20,74"), Stop("Minocqua", 45.8713, -89.7110, "GRB/20,93")),
    ),
    Route(
        id="west",
        label="West to Eau Claire and the Twin Cities",
        via="WIS 29",
        roadways=("WI-29",),
        bbox=(44.70, -91.50, 45.05, -89.66),
        counties=("Marathon", "Clark", "Chippewa"),
        stops=(WAUSAU, Stop("Abbotsford", 44.9463, -90.3162, "GRB/2,49"), Stop("Thorp", 44.9611, -90.7999, "ARX/77,116"), Stop("Chippewa Falls", 44.9369, -91.3929, "MPX/170,71")),
    ),
    Route(
        id="east",
        label="East to Green Bay",
        via="WIS 29",
        roadways=("WI-29",),
        bbox=(44.50, -89.66, 45.00, -88.00),
        counties=("Marathon", "Shawano", "Brown"),
        stops=(WAUSAU, Stop("Wittenberg", 44.8272, -89.1696, "GRB/40,45"), Stop("Shawano", 44.7822, -88.6090, "GRB/59,44"), Stop("Green Bay", 44.5192, -88.0198, "GRB/79,32")),
    ),
    Route(
        id="fox-valley",
        label="Stevens Point to Appleton",
        via="US 10",
        roadways=("US-10",),
        bbox=(44.20, -89.60, 44.60, -88.40),
        counties=("Portage", "Waupaca", "Outagamie", "Winnebago"),
        stops=(STEVENS_POINT, Stop("Waupaca", 44.3580, -89.0859, "GRB/44,23"), Stop("Appleton", 44.2619, -88.4154, "GRB/66,20")),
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

# Every distinct forecast point, Wausau first.
STOPS = tuple({s.name: s for s in (WAUSAU, *(s for r in ROUTES for s in r.stops))}.values())

# How far ahead the Wausau hourly outlook runs, and the window for per-town totals.
OUTLOOK_HOURS = 36
STOP_WINDOW_HOURS = 24

# Roadside weather sensors (WisDOT RWIS, via Iowa Environmental Mesonet).
RWIS_MAX_MILES_OFF_ROUTE = 6
RWIS_MAX_AGE_SECONDS = 2 * 60 * 60

# What WisDOT's message boards show when they have nothing to say (seen on the
# first real pull, Dec 15, 2026). Boards break the lines differently, so a page is
# compared as one string of its words.
SIGN_FILLER = frozenset({"KNOW BEFORE YOU GO 511WI.GOV"})

# NWS Winter Storm Severity Index map layers: overall impact for day 1, 2, 3.
WSSI_LAYERS = {1: 1, 2: 2, 3: 3}
