"""Splits a stored source's text into passages that keep exact offsets into that text.

A chunk's text is always `text[char_start:char_end]`, so a citation can be shown in place and
checked against the source. Boundaries prefer paragraphs, then sentences, then whitespace.
Sizes are in characters: about 1,000 characters stays under the 256-word-piece input limit of
the smallest embedding model evaluated (all-MiniLM-L6-v2), so no model silently truncates.
"""

import re
from dataclasses import dataclass

TARGET_CHARS = 700
MAX_CHARS = 1000

_PARAGRAPH_BREAK = re.compile(r"\n[ \t]*\n\s*")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


@dataclass(frozen=True)
class Page:
    page: int
    char_start: int
    char_end: int


@dataclass(frozen=True)
class Chunk:
    index: int
    text: str
    char_start: int
    char_end: int
    page: int | None


def _trimmed(text: str, start: int, end: int) -> tuple[int, int] | None:
    while start < end and text[start].isspace():
        start += 1
    while end > start and text[end - 1].isspace():
        end -= 1
    return (start, end) if end > start else None


def _split(text: str, start: int, end: int, pattern: re.Pattern[str]) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    pos = start
    for m in pattern.finditer(text, start, end):
        span = _trimmed(text, pos, m.start())
        if span:
            spans.append(span)
        pos = m.end()
    last = _trimmed(text, pos, end)
    if last:
        spans.append(last)
    return spans


def _hard_split(text: str, start: int, end: int) -> list[tuple[int, int]]:
    """Last resort for a run of text with no sentence end: cut at whitespace before MAX_CHARS."""
    spans: list[tuple[int, int]] = []
    while end - start > MAX_CHARS:
        cut = text.rfind(" ", start + TARGET_CHARS // 2, start + MAX_CHARS)
        if cut <= start:
            cut = start + MAX_CHARS
        span = _trimmed(text, start, cut)
        if span:
            spans.append(span)
        start = cut
    span = _trimmed(text, start, end)
    if span:
        spans.append(span)
    return spans


def _units(text: str) -> list[tuple[int, int]]:
    """Paragraphs, with over-long ones split into sentences (and over-long sentences cut)."""
    units: list[tuple[int, int]] = []
    for p_start, p_end in _split(text, 0, len(text), _PARAGRAPH_BREAK):
        if p_end - p_start <= MAX_CHARS:
            units.append((p_start, p_end))
            continue
        for s_start, s_end in _split(text, p_start, p_end, _SENTENCE_END):
            if s_end - s_start <= MAX_CHARS:
                units.append((s_start, s_end))
            else:
                units.extend(_hard_split(text, s_start, s_end))
    return units


def _page_of(pages: list[Page], offset: int) -> int | None:
    for p in pages:
        if p.char_start <= offset < p.char_end:
            return p.page
    return None


def chunk_text(text: str, pages: list[Page] | None = None) -> list[Chunk]:
    """Groups consecutive units into chunks of about TARGET_CHARS, never over MAX_CHARS."""
    spans: list[tuple[int, int]] = []
    for start, end in _units(text):
        if spans:
            cur_start, cur_end = spans[-1]
            if cur_end - cur_start < TARGET_CHARS and end - cur_start <= MAX_CHARS:
                spans[-1] = (cur_start, end)
                continue
        spans.append((start, end))
    pages = pages or []
    return [
        Chunk(index=i, text=text[s:e], char_start=s, char_end=e, page=_page_of(pages, s))
        for i, (s, e) in enumerate(spans)
    ]
