"""Text extraction from student-provided files: PDF, DOCX and plain text.

The type is detected from the file's bytes, never from its name. Unsupported or unreadable
files return an explicit status and reason; content is never guessed (e.g. from a filename).
"""

import io
import zipfile
from dataclasses import dataclass, field
from typing import Literal

import docx
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.schemas.analysis import PageSpan

MAX_BYTES = 20 * 1024 * 1024
MAX_PAGES = 300
MAX_CHARS = 500_000

FileKind = Literal["pdf", "docx", "txt", "unknown"]
Status = Literal["processed", "unsupported", "failed"]


@dataclass
class ParsedDocument:
    status: Status
    kind: FileKind
    text: str = ""
    pages: list[PageSpan] = field(default_factory=list)
    reason: str | None = None
    truncated: bool = False


def detect_kind(data: bytes) -> FileKind:
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if "word/document.xml" in z.namelist():
                    return "docx"
        except zipfile.BadZipFile:
            return "unknown"
        return "unknown"
    if b"\x00" not in data[:8192]:
        try:
            data.decode("utf-8-sig")
            return "txt"
        except UnicodeDecodeError:
            return "unknown"
    return "unknown"


def _cap(text: str) -> tuple[str, bool]:
    return (text[:MAX_CHARS], True) if len(text) > MAX_CHARS else (text, False)


def _parse_pdf(data: bytes) -> ParsedDocument:
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            return ParsedDocument("unsupported", "pdf", reason="The PDF is password-protected.")
        parts: list[str] = []
        spans: list[PageSpan] = []
        cursor = 0
        for n, page in enumerate(reader.pages[:MAX_PAGES], start=1):
            page_text = (page.extract_text() or "").strip()
            if parts:
                cursor += 2  # "\n\n" separator
            spans.append(PageSpan(page=n, char_start=cursor, char_end=cursor + len(page_text)))
            parts.append(page_text)
            cursor += len(page_text)
        text = "\n\n".join(parts)
    except (PdfReadError, ValueError, KeyError) as exc:
        return ParsedDocument(
            "failed", "pdf", reason=f"The PDF couldn't be read ({type(exc).__name__})."
        )
    if not text.strip():
        return ParsedDocument(
            "unsupported",
            "pdf",
            reason="The PDF has no extractable text (it may be scanned images). Text recognition (OCR) isn't supported.",
        )
    text, truncated = _cap(text)
    return ParsedDocument(
        "processed",
        "pdf",
        text=text,
        pages=spans,
        truncated=truncated or len(reader.pages) > MAX_PAGES,
    )


def _parse_docx(data: bytes) -> ParsedDocument:
    try:
        document = docx.Document(io.BytesIO(data))
    except Exception as exc:  # python-docx raises several unrelated types for corrupt files
        return ParsedDocument(
            "failed", "docx", reason=f"The Word file couldn't be read ({type(exc).__name__})."
        )
    blocks = [p.text for p in document.paragraphs if p.text.strip()]
    for table in document.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                blocks.append(" | ".join(cells))
    text = "\n".join(blocks)
    if not text.strip():
        return ParsedDocument("unsupported", "docx", reason="The Word file contains no text.")
    text, truncated = _cap(text)
    return ParsedDocument("processed", "docx", text=text, truncated=truncated)


def parse_document(data: bytes) -> ParsedDocument:
    if len(data) > MAX_BYTES:
        return ParsedDocument("unsupported", "unknown", reason="The file is larger than 20 MB.")
    kind = detect_kind(data)
    if kind == "pdf":
        return _parse_pdf(data)
    if kind == "docx":
        return _parse_docx(data)
    if kind == "txt":
        text, truncated = _cap(data.decode("utf-8-sig"))
        if not text.strip():
            return ParsedDocument("unsupported", "txt", reason="The text file is empty.")
        return ParsedDocument("processed", "txt", text=text, truncated=truncated)
    return ParsedDocument(
        "unsupported",
        "unknown",
        reason="Only PDF, Word (.docx) and plain-text files are supported.",
    )
