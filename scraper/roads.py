"""Normalize 511WI roadway names to canonical tokens.

511WI spells the same highway differently per feed (confirmed Dec 15, 2026):
  winter roads + events:  "I-39", "US-51", "WI-29", "I-39, I-90, I-94", "US-51-BR", "STH 22"
  cameras:                "I-39/US 51", "US 51", "WIS 29", "I-39/90/94", "I-94 EB"
Every one of those becomes a set like {"I-39", "US-51"}. Local street names
("Bluemound Rd") produce an empty set.
"""
import re

_PREFIX = {"I": "I", "IH": "I", "US": "US", "USH": "US", "WI": "WI", "WIS": "WI", "STH": "WI"}
_HIGHWAY = re.compile(r"(IH|I|USH|US|WIS|WI|STH)[\s-]?(\d+)(-BR)?")
_DIRECTION = re.compile(r"\s+(EB|WB|NB|SB)$")


def tokens(name: str) -> frozenset[str]:
    found: set[str] = set()
    prefix = None
    for part in re.split(r"[,/]", name.upper()):
        part = _DIRECTION.sub("", part.strip())
        match = _HIGHWAY.fullmatch(part)
        if match:
            prefix = _PREFIX[match[1]]
            found.add(f"{prefix}-{match[2]}{match[3] or ''}")
        elif part.isdigit() and prefix:
            found.add(f"{prefix}-{part}")  # "I-39/90/94": bare numbers share the prefix
    return frozenset(found)
