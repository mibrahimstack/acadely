"""Deterministic evidence check: does a proposed quote really exist in the source?

This is the core zero-guessing guard. A model can paraphrase or invent text; only quotes that
occur in the source (after normalizing whitespace and typographic punctuation) are accepted,
and their exact character offsets in the ORIGINAL text are recorded.
"""

from dataclasses import dataclass

# Typographic variants a model may "fix" when copying. Mapped to one canonical character each.
# Built from code points so every look-alike character is explicit (no invisible literals).
_SINGLE_QUOTES = [0x2018, 0x2019, 0x201A, 0x2032]  # curly/low single quotes, prime -> '
_DOUBLE_QUOTES = [0x201C, 0x201D, 0x201E, 0x2033]  # curly/low double quotes, double prime -> "
_DASHES = [0x2013, 0x2014, 0x2212]  # en dash, em dash, minus -> -
_SPACES = [0x00A0, 0x2009, 0x202F]  # no-break, thin, narrow no-break -> space
_CANON = str.maketrans(
    {chr(c): "'" for c in _SINGLE_QUOTES}
    | {chr(c): '"' for c in _DOUBLE_QUOTES}
    | {chr(c): "-" for c in _DASHES}
    | {chr(c): " " for c in _SPACES}
    | {chr(0x2026): "..."}  # horizontal ellipsis
)

MIN_QUOTE_CHARS = 3
MAX_QUOTE_CHARS = 600


@dataclass(frozen=True)
class Match:
    start: int  # offset in the original text
    end: int
    text: str  # original characters at [start, end)


def _normalize_with_map(text: str) -> tuple[str, list[int]]:
    """Canonical form + a map from each canonical character to its original offset.

    Whitespace runs collapse to one space; typographic characters become ASCII (the ellipsis
    expands to three dots, all mapped to the same original offset).
    """
    out: list[str] = []
    index: list[int] = []
    in_space = False
    for i, ch in enumerate(text):
        if ch.isspace():
            if not in_space and out:
                out.append(" ")
                index.append(i)
            in_space = True
            continue
        in_space = False
        for c in ch.translate(_CANON):
            out.append(c)
            index.append(i)
    # Trim a trailing space produced by trailing whitespace.
    if out and out[-1] == " ":
        out.pop()
        index.pop()
    return "".join(out), index


def _find_whole(text: str, quote: str) -> int:
    """First occurrence of `quote` that doesn't start or end inside a word.

    A plain substring search would accept "in C" from "round-robin CPU": the characters exist,
    but the source never says it. Where the quote begins (ends) with a letter or digit, the
    character before (after) the match must not be one.
    """
    pos = text.find(quote)
    while pos >= 0:
        end = pos + len(quote)
        starts_ok = not quote[0].isalnum() or pos == 0 or not text[pos - 1].isalnum()
        ends_ok = not quote[-1].isalnum() or end == len(text) or not text[end].isalnum()
        if starts_ok and ends_ok:
            return pos
        pos = text.find(quote, pos + 1)
    return -1


def find_quote(source: str, quote: str) -> Match | None:
    """Locate `quote` in `source`. Returns None if it isn't there (the claim is then rejected)."""
    norm_quote, _ = _normalize_with_map(quote.strip())
    # Models sometimes wrap quotes in quotation marks; strip one matching pair.
    if len(norm_quote) >= 2 and norm_quote[0] == norm_quote[-1] and norm_quote[0] in "'\"":
        norm_quote = norm_quote[1:-1].strip()
    if not (MIN_QUOTE_CHARS <= len(norm_quote) <= MAX_QUOTE_CHARS):
        return None
    norm_source, index = _normalize_with_map(source)
    pos = _find_whole(norm_source, norm_quote)
    if pos < 0:
        return None
    start = index[pos]
    end = index[pos + len(norm_quote) - 1] + 1
    return Match(start=start, end=end, text=source[start:end])
