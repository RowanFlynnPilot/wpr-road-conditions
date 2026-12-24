"""Coverage: Marathon County, the ten-county region around it, and the routes out of Wausau.

A route is one or more legs. A leg claims a segment, event or camera when its
roadway name contains one of the leg's `roadways` tokens (see roads.py), it sits
inside `bbox` (south, west, north, east), and, where the leg names `counties`
and the item has a county, the county is one of them. A route's own `counties`
decide which NWS alerts attach.

The region claims everything in `REGION_COUNTIES`, whatever the highway.

Road names and boxes of the five long corridors were checked against a real
511WI pull on Dec 15, 2026. The five shorter routes added later were planned
from 511WI's public segment list (county, highway and description of every
stretch) plus the Marathon County geometry; outside Marathon their boxes rest on
the map, not on a pull. The build raises if an area matches zero segments.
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

# Marathon and the counties around it (Oneida is not adjacent, but it is where
# US 51 and WIS 17 take Wausau traffic). Every reported highway in these.
REGION_ID = "region"
REGION_LABEL = "Central Wisconsin"
REGION_VIA = "10 counties"
REGION_COUNTIES = (
    "Marathon", "Lincoln", "Langlade", "Shawano", "Waupaca", "Portage", "Wood", "Clark", "Taylor", "Oneida",
)
# For cameras and events that come without a county.
REGION_BBOX = (44.24, -90.93, 45.90, -88.60)


@dataclass(frozen=True)
class Leg:
    roadways: tuple[str, ...]
    bbox: tuple[float, float, float, float]
    # Empty means any county.
    counties: tuple[str, ...] = ()
    # Normally a stretch belongs to a leg when its midpoint is in the box. With
    # `reach`, a stretch that only crosses the box belongs too, for the part inside:
    # 511 reports WIS 29 from County M to the Clark County line as one stretch, and
    # the Marshfield route leaves it a few miles in.
    reach: bool = False


@dataclass(frozen=True)
class Route:
    id: str
    label: str
    via: str
    legs: tuple[Leg, ...]
    counties: tuple[str, ...]
    # In travel order. The straight lines between them are the route's "axis":
    # segments, events and cameras are placed on the strip by projecting onto it.
    stops: tuple[Stop, ...]
    # A connector: a direct road between two towns that are otherwise joined only by
    # way of Wausau. It gets no card; the page uses it to build trips from other towns.
    link: bool = False


ROUTES = (
    Route(
        id="south",
        label="South to Stevens Point and Madison",
        via="I-39",
        # I-39 only: south of Portage, "US-51" is the separate two-lane highway.
        legs=(Leg(("I-39",), (43.05, -89.80, 44.95, -89.20)),),
        counties=("Marathon", "Portage", "Waushara", "Marquette", "Columbia", "Dane"),
        stops=(WAUSAU, STEVENS_POINT, Stop("Portage", 43.5391, -89.4626, "MKX/35,86"), Stop("Madison", 43.0731, -89.4012, "MKX/38,64")),
    ),
    Route(
        id="north",
        label="North to Merrill and Minocqua",
        via="US 51",
        # Starts at the WIS 29 interchange, where I-39 ends and the road is US 51 alone.
        legs=(Leg(("US-51",), (44.92, -89.95, 45.90, -89.40)),),
        counties=("Marathon", "Lincoln", "Oneida"),
        stops=(WAUSAU, Stop("Merrill", 45.1805, -89.6835, "GRB/23,61"), Stop("Tomahawk", 45.4711, -89.7299, "GRB/20,74"), Stop("Minocqua", 45.8713, -89.7110, "GRB/20,93")),
    ),
    Route(
        id="west",
        label="West to Eau Claire and the Twin Cities",
        via="WIS 29",
        legs=(Leg(("WI-29",), (44.70, -91.50, 45.05, -89.66)),),
        counties=("Marathon", "Clark", "Chippewa"),
        stops=(WAUSAU, Stop("Abbotsford", 44.9463, -90.3162, "GRB/2,49"), Stop("Thorp", 44.9611, -90.7999, "ARX/77,116"), Stop("Chippewa Falls", 44.9369, -91.3929, "MPX/170,71")),
    ),
    Route(
        id="east",
        label="East to Green Bay",
        via="WIS 29",
        legs=(Leg(("WI-29",), (44.50, -89.66, 45.00, -88.00)),),
        counties=("Marathon", "Shawano", "Brown"),
        stops=(WAUSAU, Stop("Wittenberg", 44.8272, -89.1696, "GRB/40,45"), Stop("Shawano", 44.7822, -88.6090, "GRB/59,44"), Stop("Green Bay", 44.5192, -88.0198, "GRB/79,32")),
    ),
    Route(
        id="marshfield",
        label="Southwest to Marshfield",
        via="WIS 29 · WIS 97",
        legs=(
            # WIS 29 from Wausau as far as the County M stretch; WIS 97 turns south just past it.
            Leg(("WI-29",), (44.85, -90.085, 45.00, -89.66), ("Marathon",), reach=True),
            # WIS 97 south of WIS 29 only; north of it the road goes to Athens.
            Leg(("WI-97",), (44.60, -90.25, 44.95, -90.00), ("Marathon", "Wood")),
        ),
        counties=("Marathon", "Wood"),
        stops=(WAUSAU, Stop("Stratford", 44.8011, -90.0793, "GRB/10,42"), Stop("Marshfield", 44.6689, -90.1718, "GRB/7,36")),
    ),
    Route(
        id="rapids",
        label="South to Wisconsin Rapids",
        via="I-39 · WIS 34",
        legs=(
            Leg(("I-39",), (44.68, -89.75, 44.95, -89.60), ("Marathon",)),
            Leg(("WI-34",), (44.35, -89.90, 44.75, -89.60), ("Marathon", "Portage", "Wood")),
            # WIS 34 rides on US 10 for four miles west of Junction City; 511 reports that
            # piece as US 10 only, which left Wisconsin Rapids cut off from the rest.
            Leg(("US-10",), (44.58, -89.81, 44.62, -89.717), ("Portage",), reach=True),
        ),
        counties=("Marathon", "Portage", "Wood"),
        stops=(WAUSAU, Stop("Mosinee", 44.7930, -89.7032, "GRB/23,43"), Stop("Wisconsin Rapids", 44.3836, -89.8173, "GRB/20,23")),
    ),
    Route(
        id="antigo",
        label="Northeast to Antigo",
        via="WIS 52 · US 45",
        legs=(
            Leg(("WI-52",), (44.95, -89.62, 45.10, -89.15), ("Marathon", "Shawano")),
            Leg(("US-45",), (44.98, -89.25, 45.16, -89.10), ("Shawano", "Langlade")),
        ),
        counties=("Marathon", "Shawano", "Langlade"),
        stops=(WAUSAU, Stop("Aniwa", 45.0105, -89.2073, "GRB/39,53"), Stop("Antigo", 45.1402, -89.1523, "GRB/40,59")),
    ),
    Route(
        id="medford",
        label="Northwest to Medford",
        via="WIS 29 · WIS 13",
        legs=(
            Leg(("WI-29",), (44.90, -90.33, 45.00, -89.66), ("Marathon",)),
            # WIS 13 north of WIS 29, as far as Medford.
            Leg(("WI-13",), (44.93, -90.45, 45.15, -90.25), ("Clark", "Taylor")),
        ),
        counties=("Marathon", "Clark", "Taylor"),
        stops=(WAUSAU, Stop("Abbotsford", 44.9463, -90.3162, "GRB/2,49"), Stop("Medford", 45.1386, -90.3401, "ARX/92,125")),
    ),
    Route(
        id="rhinelander",
        label="North to Rhinelander",
        via="US 51 · WIS 17",
        legs=(
            Leg(("US-51",), (44.92, -89.75, 45.20, -89.55), ("Marathon", "Lincoln")),
            Leg(("WI-64",), (45.10, -89.68, 45.30, -89.20), ("Lincoln",)),
            # WIS 17 as far as Rhinelander, not on to Eagle River.
            Leg(("WI-17",), (45.15, -89.60, 45.66, -89.25), ("Lincoln", "Langlade", "Oneida")),
        ),
        counties=("Marathon", "Lincoln", "Langlade", "Oneida"),
        stops=(WAUSAU, Stop("Merrill", 45.1805, -89.6835, "GRB/23,61"), Stop("Rhinelander", 45.6366, -89.4121, "GRB/31,82")),
    ),
    Route(
        id="fox-valley",
        label="Stevens Point to Appleton",
        via="US 10",
        legs=(Leg(("US-10",), (44.20, -89.60, 44.60, -88.40)),),
        counties=("Portage", "Waupaca", "Outagamie", "Winnebago"),
        stops=(STEVENS_POINT, Stop("Waupaca", 44.3580, -89.0859, "GRB/44,23"), Stop("Appleton", 44.2619, -88.4154, "GRB/66,20")),
    ),
)

_TOWN = {s.name: s for r in ROUTES for s in r.stops}


def _link(id: str, towns: tuple[str, ...], via: str, legs: tuple[Leg, ...], counties: tuple[str, ...]) -> Route:
    return Route(id, " to ".join((towns[0], towns[-1])), via, legs, counties, tuple(_TOWN[t] for t in towns), link=True)


# Direct roads between route towns, so a trip that does not start in Wausau need not pass
# through it. All inside the ten-county region; each was checked against the stretch
# shapes in a real pull (Dec 15, 2026). 511 names a shared roadbed by one highway only,
# so `via` lists the names 511 uses, which is not always the number on the sign.
LINKS = (
    # WIS 13's corridor: US 10 east out of Marshfield, WIS 186 south, WIS 73 east.
    _link("marshfield-rapids", ("Marshfield", "Wisconsin Rapids"), "US 10 · WIS 186 · WIS 73", (
        Leg(("WI-13",), (44.60, -90.20, 44.66, -90.10), ("Wood",)),
        Leg(("US-10",), (44.58, -90.145, 44.65, -90.02), ("Wood",), reach=True),
        Leg(("WI-186",), (44.42, -90.06, 44.64, -89.93), ("Wood",)),
        Leg(("WI-73",), (44.38, -89.97, 44.47, -89.85), ("Wood",), reach=True),
    ), ("Wood",)),
    _link("marshfield-point", ("Marshfield", "Stevens Point"), "US 10", (
        Leg(("WI-13",), (44.60, -90.20, 44.66, -90.10), ("Wood",)),
        Leg(("US-10",), (44.55, -90.145, 44.66, -89.58), ("Wood", "Portage"), reach=True),
    ), ("Wood", "Portage")),
    _link("marshfield-abbotsford", ("Marshfield", "Abbotsford"), "WIS 13", (
        Leg(("WI-13",), (44.66, -90.40, 44.95, -90.15), ("Marathon", "Wood", "Clark")),
    ), ("Wood", "Marathon", "Clark")),
    # WIS 153 across the south of Marathon County, Mosinee to Stratford.
    _link("mosinee-stratford", ("Mosinee", "Stratford"), "WIS 153", (
        Leg(("WI-153",), (44.74, -90.085, 44.84, -89.70), ("Marathon",), reach=True),
    ), ("Marathon",)),
    _link("rapids-point", ("Wisconsin Rapids", "Stevens Point"), "WIS 66", (
        Leg(("WI-66",), (44.40, -89.85, 44.54, -89.58), ("Wood", "Portage")),
    ), ("Wood", "Portage")),
    _link("antigo-wittenberg", ("Antigo", "Aniwa", "Wittenberg"), "US 45", (
        Leg(("US-45",), (44.80, -89.25, 45.16, -89.10), ("Langlade", "Shawano", "Marathon")),
    ), ("Langlade", "Shawano", "Marathon")),
    # US 45 north to Monico, US 8 west.
    _link("antigo-rhinelander", ("Antigo", "Rhinelander"), "US 45 · US 8", (
        Leg(("US-45",), (45.13, -89.25, 45.59, -89.08), ("Langlade", "Oneida"), reach=True),
        Leg(("US-8",), (45.54, -89.45, 45.66, -89.15), ("Oneida",)),
    ), ("Langlade", "Oneida")),
    _link("medford-antigo", ("Medford", "Merrill", "Antigo"), "WIS 64", (
        Leg(("WI-64",), (45.10, -90.36, 45.22, -89.14), ("Taylor", "Lincoln", "Langlade")),
    ), ("Taylor", "Lincoln", "Langlade")),
    _link("thorp-medford", ("Thorp", "Medford"), "WIS 73 · WIS 64", (
        Leg(("WI-73",), (44.94, -90.85, 45.13, -90.75), ("Clark", "Taylor")),
        Leg(("WI-64",), (45.10, -90.79, 45.16, -90.34), ("Taylor",)),
    ), ("Clark", "Taylor")),
    _link("tomahawk-rhinelander", ("Tomahawk", "Rhinelander"), "US 8", (
        Leg(("US-8",), (45.50, -89.70, 45.66, -89.36), ("Oneida", "Lincoln")),
    ), ("Lincoln", "Oneida")),
    _link("rhinelander-minocqua", ("Rhinelander", "Minocqua"), "WIS 47", (
        Leg(("WI-47",), (45.60, -89.72, 45.90, -89.40), ("Oneida",)),
    ), ("Oneida",)),
)
CARD_ROUTES = ROUTES
ROUTES = (*ROUTES, *LINKS)

# (id, label, via, counties) for every card on the page, county first.
AREAS = (
    (HOME_ID, HOME_LABEL, HOME_VIA, (HOME_COUNTY,)),
    (REGION_ID, REGION_LABEL, REGION_VIA, REGION_COUNTIES),
    *((r.id, r.label, r.via, r.counties) for r in ROUTES),
)

# How the cards are grouped on the page: the two whole-area views, the towns a
# reader drives to and back in a day, and the long corridors.
NEARBY = frozenset({"marshfield", "rapids", "antigo", "medford", "rhinelander"})
AREA_GROUP = {
    HOME_ID: "area",
    REGION_ID: "area",
    **{r.id: "link" if r.link else "near" if r.id in NEARBY else "far" for r in ROUTES},
}

# NWS alerts carry SAME codes ("0" + state FIPS + county FIPS). Matching on these
# is exact; the alert's free-text area description is not.
COUNTY_SAME = {
    "Brown": "055009",
    "Chippewa": "055017",
    "Clark": "055019",
    "Columbia": "055021",
    "Dane": "055025",
    "Langlade": "055067",
    "Lincoln": "055069",
    "Marathon": "055073",
    "Marquette": "055077",
    "Oneida": "055085",
    "Outagamie": "055087",
    "Portage": "055097",
    "Shawano": "055115",
    "Taylor": "055119",
    "Waupaca": "055135",
    "Waushara": "055137",
    "Winnebago": "055139",
    "Wood": "055141",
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

# Snowfall reports (Weather Service local storm reports, republished by the Iowa Environmental
# Mesonet): kept when measured in the last two days, a tenth of an inch or more, and within
# about 20 miles of a route town.
SNOW_REPORT_SECONDS = 48 * 3600
SNOW_REPORT_MARGIN_DEGREES = 0.3
SNOW_REPORT_LIMIT = 60

# Every distinct forecast point, Wausau first.
STOPS = tuple({s.name: s for s in (WAUSAU, *(s for r in ROUTES for s in r.stops))}.values())

# Highway shapes are thinned before they are written: 0.00015 degrees is about 55
# feet, well under the width of the line the map draws, and cuts the file by more than half.
SHAPE_TOLERANCE_DEGREES = 0.00015
# A route that uses less than this share of a stretch gets that part's shape too (`parts`).
PART_MAX_SHARE = 0.97

# How far ahead the Wausau hourly outlook runs, and the window for per-town totals.
OUTLOOK_HOURS = 36
STOP_WINDOW_HOURS = 24

# Roadside weather sensors (WisDOT RWIS, via Iowa Environmental Mesonet).
RWIS_MAX_MILES_OFF_ROUTE = 6
RWIS_MAX_AGE_SECONDS = 2 * 60 * 60
# A sensor this far from the middle reading of all the others is broken, not warm:
# Pittsville reported 98 degrees on Dec 15, 2026 while every other station read 17 to 30.
RWIS_MAX_DEGREES_FROM_MEDIAN = 25

# 511WI's public travel-time list covers a handful of short links around the
# Wausau interchange. One not refreshed in this long is left out.
TRAVEL_TIME_MAX_AGE_SECONDS = 45 * 60

# 511WI alerts list the counties they cover in `Regions` ("Marathon", "Fond Du Lac"; seen in the
# Actions log, Dec 17, 2026: one alert naming all 72). An alert is kept when it names one of
# `REGION_COUNTIES`. These region words are kept as well in case WisDOT ever sends one; the
# fetch still prints the values it sees.
ALERT_REGIONS = ("north central", "statewide")

# What WisDOT's message boards show when they have nothing to say (seen on the
# first real pull, Dec 15, 2026). Boards break the lines differently, so a page is
# compared as one string of its words.
SIGN_FILLER = frozenset({"KNOW BEFORE YOU GO 511WI.GOV"})

# NWS Winter Storm Severity Index map layers: overall impact for day 1, 2, 3.
WSSI_LAYERS = {1: 1, 2: 2, 3: 3}

# The five steps of the Weather Service's storm severity index, as its map service
# words them. Only the first has been seen in real data (Dec 15, 2026); the page
# has its own wording for each, and the fetch warns about any string not listed here.
WSSI_LEVELS = ("winter weather area", "minor", "moderate", "major", "extreme")

# Where the last run's data is published. Each run reads it back to tell a route
# that is getting worse from one that is clearing; nothing is stored anywhere else.
PUBLISHED_URL = "https://rowanflynnpilot.github.io/wpr-road-conditions/data/conditions.json"
HISTORY_SECONDS = 24 * 3600       # how much of the past each run carries forward
HISTORY_FULL_SECONDS = 2 * 3600   # every run is kept this long (the trend markers read these)
HISTORY_COARSE_SECONDS = 30 * 60  # older than that: one snapshot per half hour, stretches only
TREND_WINDOW = (40 * 60, 90 * 60)  # compare with the snapshot nearest an hour ago, within this age
TREND_SECONDS = 60 * 60
TREND_MIN_MILES = 5               # a change smaller than this (and a quarter of the total) is noise

# A route with no camera of its own borrows the nearest ones, if any are this close to it.
NEARBY_CAMERA_MILES = 20
NEARBY_CAMERA_COUNT = 3

# Weather Prediction Center odds of a heavy snow, by day (each runs 6 p.m. to 6 p.m. Central) and
# inches: the layer that holds each. Read at most every three hours: it is issued twice a day.
SNOW_ODDS_LAYERS = {
    (1, 4): 1, (1, 8): 2, (1, 12): 3,
    (2, 4): 6, (2, 8): 7, (2, 12): 8,
    (3, 4): 11, (3, 8): 12, (3, 12): 13,
    # The same service's odds of more than a quarter inch of ice, a day at a time.
    (1, "ice"): 4, (2, "ice"): 9, (3, "ice"): 14,
}
# The Weather Service offices that forecast for the route towns (the first part of `Stop.grid`),
# as the page names them. Each writes "key messages" at the top of its forecast discussion.
FORECAST_OFFICES = {"GRB": "Green Bay", "ARX": "La Crosse", "MPX": "the Twin Cities", "MKX": "Milwaukee"}
KEY_MESSAGES_REFRESH_SECONDS = 3600
KEY_MESSAGES_KEEP_SECONDS = 18 * 3600  # a discussion older than this is yesterday's thinking
KEY_MESSAGES_MAX = 6
# The Weather Prediction Center's experimental Winter Storm Outlook: the chance, for each of the
# next four days (each ends at 12Z, 6 a.m. Central), that snow or freezing rain reaches Winter
# Storm Warning levels. Contours at 10, 30, 50 and 80 percent; one layer per kind and day.
# Verified keyless Dec 22, 2026. Read and carried on the same clock as the snow odds.
STORM_OUTLOOK_LAYERS = {
    ("snow", 1): 1, ("snow", 2): 2, ("snow", 3): 3, ("snow", 4): 4,
    ("ice", 1): 7, ("ice", 2): 8, ("ice", 3): 9, ("ice", 4): 10,
}
# The Weather Prediction Center's probabilistic Winter Storm Severity Index: the chance, in each
# 24 hours out to seven days, of winter-storm impacts at a given level, overall and by cause.
# One layer per level or cause; each holds contours from 5 to 95 percent for windows that start
# every six hours. The page keeps the windows that end at 12Z (6 a.m. Central), as the storm
# outlook's days do, and chances of 10 percent or more. Verified keyless Dec 23, 2026 (Wausau:
# a 50 percent chance of minor impacts in the day ending Dec 25). Read on the snow odds' clock.
WEEK_AHEAD_LAYERS = {"minor": 1, "moderate": 2, "major": 3, "ice": 21, "blowing": 26}
WEEK_AHEAD_LEAST = 10
# Wisconsin Public Service's outage map reads this (no key, undocumented): every outage with its
# point, cause, crew status, restoration estimate and customers out by city and county. WPS
# calls the figures estimates. Other utilities serve parts of the ten counties and are not in it.
OUTAGE_UTILITY = "Wisconsin Public Service"
OUTAGE_MAX = 60
SNOW_ODDS_REFRESH_SECONDS = 3 * 3600
SNOW_ODDS_KEEP_SECONDS = 12 * 3600
# The words the service uses for its three bands (10 to 39, 40 to 69, 70 percent and up).
SNOW_ODDS_BANDS = ("slight", "moderate", "high")
