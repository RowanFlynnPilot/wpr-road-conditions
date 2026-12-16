"""Google encoded-polyline decoding and line length."""
from math import asin, cos, radians, sin, sqrt

Point = tuple[float, float]  # (lat, lon)

EARTH_RADIUS_MILES = 3958.8


def decode(encoded: str) -> list[Point]:
    points: list[Point] = []
    index = lat = lon = 0
    while index < len(encoded):
        deltas = []
        for _ in range(2):
            shift = result = 0
            while True:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lon += deltas[1]
        points.append((round(lat / 1e5, 5), round(lon / 1e5, 5)))
    return points


def encode(points: list[Point]) -> str:
    out = []
    prev_lat = prev_lon = 0
    for lat, lon in points:
        ilat, ilon = round(lat * 1e5), round(lon * 1e5)
        for delta in (ilat - prev_lat, ilon - prev_lon):
            value = ~(delta << 1) if delta < 0 else delta << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        prev_lat, prev_lon = ilat, ilon
    return "".join(out)


def simplify(points: list[Point], tolerance: float) -> list[Point]:
    """Douglas-Peucker: drop points that sit within `tolerance` degrees of the line
    through their neighbours. The ends always stay, so stretches still meet."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        (ay, ax), (by, bx) = points[first], points[last]
        # Longitude degrees are shorter than latitude degrees this far north.
        squash = cos(radians(ay))
        dx, dy = (bx - ax) * squash, by - ay
        span = dx * dx + dy * dy
        worst, at = 0.0, None
        for i in range(first + 1, last):
            px, py = (points[i][1] - ax) * squash, points[i][0] - ay
            t = max(0.0, min(1.0, (px * dx + py * dy) / span)) if span else 0.0
            off = sqrt((px - t * dx) ** 2 + (py - t * dy) ** 2)
            if off > worst:
                worst, at = off, i
        if at is not None and worst > tolerance:
            keep[at] = True
            stack += [(first, at), (at, last)]
    return [p for p, kept in zip(points, keep) if kept]


def miles(points: list[Point]) -> float:
    total = 0.0
    for (lat1, lon1), (lat2, lon2) in zip(points, points[1:]):
        dlat, dlon = radians(lat2 - lat1), radians(lon2 - lon1)
        a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
        total += 2 * EARTH_RADIUS_MILES * asin(sqrt(a))
    return total
