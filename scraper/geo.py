"""Place a point along a route's axis (the straight lines between its stops)."""
from math import cos, hypot, radians

from .polyline import Point

MILES_PER_DEGREE = 69.05


def _xy(point: Point, lat0: float) -> tuple[float, float]:
    return point[1] * cos(radians(lat0)) * MILES_PER_DEGREE, point[0] * MILES_PER_DEGREE


def length(path: list[Point]) -> float:
    lat0 = path[0][0]
    xy = [_xy(p, lat0) for p in path]
    return sum(hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(xy, xy[1:]))


def locate(point: Point, path: list[Point]) -> tuple[float, float]:
    """(miles along the path, miles off it) for the nearest spot on the path."""
    lat0 = path[0][0]
    px, py = _xy(point, lat0)
    xy = [_xy(p, lat0) for p in path]
    best = (0.0, float("inf"))
    walked = 0.0
    for (ax, ay), (bx, by) in zip(xy, xy[1:]):
        dx, dy = bx - ax, by - ay
        leg = hypot(dx, dy)
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (leg * leg)))
        off = hypot(px - (ax + t * dx), py - (ay + t * dy))
        if off < best[1]:
            best = (walked + t * leg, off)
        walked += leg
    return best
