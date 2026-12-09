from evaluation.retrieval.scoring import (
    Passage,
    Question,
    is_hit,
    load_corpus,
    load_questions,
    passages,
    score,
    summarize,
)


def test_every_gold_quote_occurs_once_and_pages_cover_their_documents() -> None:
    sources = load_corpus()
    questions = load_questions(sources)  # raises if a quote is missing or repeated
    assert sum(q.source is not None for q in questions) >= 30
    assert sum(q.source is None for q in questions) >= 10
    for s in sources:
        if s.pages:
            assert s.pages[0].char_start == 0 and s.pages[-1].char_end == len(s.text)
            assert all(
                a.char_end == b.char_start for a, b in zip(s.pages, s.pages[1:], strict=False)
            )


def test_every_answer_lies_in_some_passage() -> None:
    sources = load_corpus()
    ps = passages(sources)
    for q in load_questions(sources):
        if q.source:
            assert any(is_hit(q, p) for p in ps), q.id


def test_hits_are_by_location_not_wording() -> None:
    sources = load_corpus()
    ps = passages(sources)
    q = next(x for x in load_questions(sources) if x.id == "q01")
    same_words_elsewhere = Question("x", "os", q.question, "os-p2", (0, 5))
    target = next(p for p in ps if is_hit(q, p))
    assert not is_hit(same_words_elsewhere, target)


def test_summary_counts_ranks_and_scores() -> None:
    sources = load_corpus()
    ps: list[Passage] = passages(sources)[:2]
    a = Question(
        "a", "os", "?", ps[0].source.id, (ps[0].chunk.char_start, ps[0].chunk.char_start + 3)
    )
    u = Question("u", "os", "?", None, None)
    results = score([a, u], ps, [[0.0, 1.0], [1.0, 1.0]], [[1.0, 0.0], [0.0, 1.0]])
    assert results[0].first_hit_rank == 2
    s = summarize(results)
    assert s["recall@1"] == 0.0 and s["recall@3"] == 1.0 and s["mrr"] == 0.5
