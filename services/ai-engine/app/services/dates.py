"""Deterministic reading of calendar dates in deadline text, to compare with Classroom's date.

Only unambiguous forms are read: a month name with a day ("March 6", "Mar. 6th",
"6 March", "6th of March"), optionally with a year. Numeric dates like 4/5 are skipped:
whether that means April 5 or May 4 depends on the writer's locale, so guessing would be
wrong half the time. Weekday-only phrases ("Friday") carry no date and are skipped too.
"""

import re
from dataclasses import dataclass
from datetime import date

_MONTHS = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}
_MONTH = (
    r"(?P<{name}>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|"
    r"aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?"
)
_DAY = r"(?P<{name}>[0-3]?\d)(?:st|nd|rd|th)?"
_YEAR = r"(?:,?\s+(?P<{name}>20\d\d))?"

_MONTH_FIRST = re.compile(
    r"\b"
    + _MONTH.format(name="m1")
    + r"\s+"
    + _DAY.format(name="d1")
    + r"\b"
    + _YEAR.format(name="y1"),
    re.IGNORECASE,
)
_DAY_FIRST = re.compile(
    r"\b"
    + _DAY.format(name="d2")
    + r"\s+(?:of\s+)?"
    + _MONTH.format(name="m2")
    + r"\b"
    + _YEAR.format(name="y2"),
    re.IGNORECASE,
)

# Time zones span UTC-12 to UTC+14, so a local due date can differ from its UTC date by one
# day. Two or more days apart is a real disagreement.
CONFLICT_DAYS = 2


@dataclass(frozen=True)
class TextDate:
    month: int
    day: int
    year: int | None


def dates_in(text: str) -> list[TextDate]:
    found: list[TextDate] = []
    for pattern, m_key, d_key, y_key in (
        (_MONTH_FIRST, "m1", "d1", "y1"),
        (_DAY_FIRST, "m2", "d2", "y2"),
    ):
        for m in pattern.finditer(text):
            month = _MONTHS[m.group(m_key).lower()[:3]]  # first 3 letters are unique
            day = int(m.group(d_key))
            year = int(m.group(y_key)) if m.group(y_key) else None
            if 1 <= day <= 31:
                found.append(TextDate(month, day, year))
    return list(dict.fromkeys(found))


def date_spans(text: str) -> list[tuple[TextDate, int]]:
    """Each readable date with the offset where it starts, in text order."""
    spans: list[tuple[TextDate, int]] = []
    for pattern, m_key, d_key, y_key in (
        (_MONTH_FIRST, "m1", "d1", "y1"),
        (_DAY_FIRST, "m2", "d2", "y2"),
    ):
        for m in pattern.finditer(text):
            day = int(m.group(d_key))
            if 1 <= day <= 31:
                month = _MONTHS[m.group(m_key).lower()[:3]]
                year = int(m.group(y_key)) if m.group(y_key) else None
                spans.append((TextDate(month, day, year), m.start()))
    return sorted(spans, key=lambda s: s[1])


def days_apart(text_date: TextDate, due: date) -> int | None:
    """Smallest distance in days, trying the due date's year and its neighbours when the text
    gives no year (a deadline near New Year). None if the date doesn't exist (e.g. Feb 30)."""
    years = [text_date.year] if text_date.year else [due.year - 1, due.year, due.year + 1]
    best: int | None = None
    for y in years:
        try:
            d = date(y, text_date.month, text_date.day)
        except ValueError:
            continue
        gap = abs((d - due).days)
        best = gap if best is None else min(best, gap)
    return best
