"""When a scheduled (WZDx) work zone is actually in effect.

511WI lists overnight-only roadwork all day; the hours are only in the text:
  "... Daily from 12/15/2026 to 12/16/2026, 08:30 PM - 04:00 AM, T, W"
  "... Daily from 09/14/2026 to 12/18/2026, 12:00 AM - 06:00 AM, M, T, W, Th, F (excluding Sun, Sat)"
  "... Weekly from 09/13/2026 to 12/18/2026, 10:00 PM Sun - 08:00 AM Fri"
(all seen Dec 15, 2026). The day letters are the days a window starts. A
description with no such sentence has no known hours and returns None.
"""
import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

CENTRAL = ZoneInfo("America/Chicago")

_DATE = r"(\d\d/\d\d/\d{4})"
_CLOCK = r"(\d\d:\d\d [AP]M)"
_DAILY = re.compile(rf"Daily from {_DATE} to {_DATE}, {_CLOCK} - {_CLOCK}(?:, ([A-Za-z, ]+?))?(?: \(excluding [^)]*\))?\s*$")
_WEEKLY = re.compile(rf"Weekly from {_DATE} to {_DATE}, {_CLOCK} (\w+) - {_CLOCK} (\w+)\s*$")
# datetime.weekday(): Monday is 0.
_DAYS = {"M": 0, "T": 1, "W": 2, "Th": 3, "F": 4, "Sat": 5, "Sun": 6,
         "Mon": 0, "Tue": 1, "Wed": 2, "Thu": 3, "Fri": 4}


def _day(text: str) -> date:
    return datetime.strptime(text, "%m/%d/%Y").date()


def _clock(text: str) -> time:
    return datetime.strptime(text, "%I:%M %p").time()


def _at(day: date, clock: time) -> datetime:
    return datetime.combine(day, clock, CENTRAL)


def _end(day: date, clock: time) -> datetime:
    # "11:59 PM" is how the feed writes "through midnight".
    if clock == time(23, 59):
        return _at(day + timedelta(days=1), time(0, 0))
    return _at(day, clock)


def window(description: str, now: int) -> dict | None:
    """The window in effect at `now`, or else the next one: {"start", "end"} in unix
    seconds. None when the text gives no hours or its last window has passed."""
    today = datetime.fromtimestamp(now, CENTRAL).date()
    candidates: list[tuple[datetime, datetime]] = []
    daily = _DAILY.search(description)
    weekly = _WEEKLY.search(description)
    if daily:
        first, last, opens, closes = _day(daily[1]), _day(daily[2]), _clock(daily[3]), _clock(daily[4])
        days = {_DAYS[d.strip()] for d in daily[5].split(",")} if daily[5] else set(range(7))
        for offset in range(-1, 8):
            day = today + timedelta(days=offset)
            if not first <= day <= last or day.weekday() not in days:
                continue
            overnight = closes <= opens and closes != time(23, 59)
            candidates.append((_at(day, opens), _end(day + timedelta(days=overnight), closes)))
    elif weekly:
        first, last = _day(weekly[1]), _day(weekly[2])
        opens, from_day, closes, to_day = _clock(weekly[3]), _DAYS[weekly[4]], _clock(weekly[5]), _DAYS[weekly[6]]
        for offset in range(-7, 8):
            day = today + timedelta(days=offset)
            if not first <= day <= last or day.weekday() != from_day:
                continue
            length = (to_day - from_day) % 7 or 7
            candidates.append((_at(day, opens), _end(day + timedelta(days=length), closes)))
    for start, end in sorted(candidates):
        if end.timestamp() > now:
            return {"start": int(start.timestamp()), "end": int(end.timestamp())}
    return None
