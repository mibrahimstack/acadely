import io

import docx

from app.parsers.documents import detect_kind, parse_document


def make_pdf(pages: list[str]) -> bytes:
    """A minimal valid PDF with one text line per page (built by hand; no PDF library needed)."""
    objects: list[bytes] = []
    n = len(pages)
    page_ids = [3 + i * 2 for i in range(n)]
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    kids = " ".join(f"{pid} 0 R" for pid in page_ids).encode()
    objects.append(b"<< /Type /Pages /Kids [" + kids + b"] /Count " + str(n).encode() + b" >>")
    font_id = 3 + n * 2
    for i, text in enumerate(pages):
        content_id = page_ids[i] + 1
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {content_id} 0 R "
            f"/Resources << /Font << /F1 {font_id} 0 R >> >> >>".encode()
        )
        stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
        objects.append(
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream"
        )
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    )
    return out.getvalue()


def make_docx(paragraphs: list[str], table: list[list[str]] | None = None) -> bytes:
    d = docx.Document()
    for p in paragraphs:
        d.add_paragraph(p)
    if table:
        t = d.add_table(rows=len(table), cols=len(table[0]))
        for r, row in enumerate(table):
            for c, cell in enumerate(row):
                t.cell(r, c).text = cell
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_detects_type_from_bytes_not_name() -> None:
    assert detect_kind(make_pdf(["x"])) == "pdf"
    assert detect_kind(make_docx(["x"])) == "docx"
    assert detect_kind(b"plain text") == "txt"
    assert detect_kind(b"\x89PNG\r\n\x1a\n\x00\x00") == "unknown"
    assert detect_kind(b"PK\x03\x04not-a-zip") == "unknown"


def test_pdf_text_with_page_spans() -> None:
    doc = parse_document(make_pdf(["Rubric: Implementation 40 percent", "Report 30 percent"]))
    assert doc.status == "processed"
    assert "Implementation 40 percent" in doc.text
    assert [p.page for p in doc.pages] == [1, 2]
    second = doc.pages[1]
    assert doc.text[second.char_start : second.char_end] == "Report 30 percent"


def test_pdf_without_text_is_reported_not_guessed() -> None:
    doc = parse_document(make_pdf([""]))
    assert doc.status == "unsupported"
    assert doc.reason is not None and "no extractable text" in doc.reason


def test_corrupt_pdf_fails_cleanly() -> None:
    doc = parse_document(b"%PDF-1.4\nthis is not really a pdf")
    assert doc.status in ("failed", "unsupported")
    assert doc.text == ""


def test_docx_paragraphs_and_tables() -> None:
    doc = parse_document(
        make_docx(["Use Python 3.", "Submit a PDF."], [["Criterion", "Weight"], ["Code", "40%"]])
    )
    assert doc.status == "processed"
    assert "Use Python 3." in doc.text and "Code | 40%" in doc.text


def test_unsupported_and_oversized_files() -> None:
    assert parse_document(b"\x89PNG\r\n\x1a\n\x00\x00").status == "unsupported"
    assert parse_document(b"x" * (20 * 1024 * 1024 + 1)).status == "unsupported"
    assert parse_document(b"   ").status == "unsupported"
