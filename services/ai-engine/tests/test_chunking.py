from app.rag.chunking import MAX_CHARS, TARGET_CHARS, Page, chunk_text


def test_every_chunk_is_an_exact_slice_of_the_source() -> None:
    text = "Intro paragraph.\n\nSecond paragraph about the lab.\n\n\nThird one, after extra blank lines."
    chunks = chunk_text(text)
    assert chunks, "expected at least one chunk"
    for c in chunks:
        assert text[c.char_start : c.char_end] == c.text
        assert c.text == c.text.strip()


def test_short_paragraphs_are_grouped_up_to_the_target() -> None:
    para = "A sentence about the course. " * 5  # ~145 chars
    text = "\n\n".join([para.strip()] * 12)
    chunks = chunk_text(text)
    assert len(chunks) > 1
    assert all(len(c.text) <= MAX_CHARS for c in chunks)
    # Grouping stops once a chunk reaches the target, so none (but the last) is tiny.
    assert all(len(c.text) >= TARGET_CHARS - len(para) for c in chunks[:-1])


def test_a_long_paragraph_is_split_at_sentence_ends() -> None:
    sentence = "The report must compare two sorting algorithms on real data. "
    text = (sentence * 40).strip()
    chunks = chunk_text(text)
    assert len(chunks) > 1
    for c in chunks:
        assert len(c.text) <= MAX_CHARS
        assert c.text.endswith(".")


def test_text_without_sentence_ends_is_cut_at_whitespace() -> None:
    text = " ".join(["word"] * 600)  # 2,999 chars, no punctuation
    chunks = chunk_text(text)
    assert all(len(c.text) <= MAX_CHARS for c in chunks)
    assert all(not c.text.startswith(" ") and "wor d" not in c.text for c in chunks)
    assert "".join(c.text for c in chunks).replace(" ", "") == text.replace(" ", "")


def test_chunks_know_their_page() -> None:
    text = "Page one text.\n\n" + "x" * 900 + "\n\nPage two text."
    split = text.index("Page two")
    pages = [Page(1, 0, split), Page(2, split, len(text))]
    chunks = chunk_text(text, pages)
    assert chunks[0].page == 1
    assert chunks[-1].page == 2


def test_empty_or_blank_text_has_no_chunks() -> None:
    assert chunk_text("") == []
    assert chunk_text(" \n\n \t") == []
