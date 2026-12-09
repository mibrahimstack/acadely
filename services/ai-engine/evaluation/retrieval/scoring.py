"""Retrieval evaluation: loading the labelled set, ranking passages, and scoring.

A passage is a hit for a question when it comes from the question's source and overlaps the
character span of the question's gold quote. Scoring is by location, not wording, so a model
gets no credit for retrieving a different passage that happens to share words.
"""

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

from app.rag.chunking import Chunk, Page, chunk_text

HERE = Path(__file__).parent
KS = (1, 3, 5)


@dataclass(frozen=True)
class Source:
    id: str
    type: str
    course: str
    label: str
    text: str
    pages: list[Page] = field(default_factory=list)


@dataclass(frozen=True)
class Passage:
    source: Source
    chunk: Chunk


@dataclass(frozen=True)
class Question:
    id: str
    course: str
    question: str
    source: str | None  # None: unanswerable
    span: tuple[int, int] | None


def load_corpus() -> list[Source]:
    data = json.loads((HERE / "corpus.json").read_text(encoding="utf-8"))
    return [
        Source(
            id=s["id"],
            type=s["type"],
            course=s["course"],
            label=s["label"],
            text=s["text"],
            pages=[Page(p["page"], p["char_start"], p["char_end"]) for p in s.get("pages", [])],
        )
        for s in data["sources"]
    ]


def load_questions(sources: list[Source]) -> list[Question]:
    data = json.loads((HERE / "questions.json").read_text(encoding="utf-8"))
    by_id = {s.id: s for s in sources}
    out: list[Question] = []
    for q in data["answerable"]:
        text = by_id[q["source"]].text
        start = text.find(q["quote"])
        if start < 0 or text.find(q["quote"], start + 1) >= 0:
            raise ValueError(f"{q['id']}: gold quote must occur exactly once in {q['source']}")
        out.append(
            Question(
                q["id"], q["course"], q["question"], q["source"], (start, start + len(q["quote"]))
            )
        )
    out.extend(
        Question(q["id"], q["course"], q["question"], None, None) for q in data["unanswerable"]
    )
    return out


def passages(sources: list[Source]) -> list[Passage]:
    return [Passage(s, c) for s in sources for c in chunk_text(s.text, s.pages)]


def is_hit(q: Question, p: Passage) -> bool:
    if q.source is None or q.span is None or p.source.id != q.source:
        return False
    return p.chunk.char_start < q.span[1] and q.span[0] < p.chunk.char_end


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def rank(query: list[float], vectors: list[list[float]]) -> list[tuple[int, float]]:
    scored = [(i, cosine(query, v)) for i, v in enumerate(vectors)]
    return sorted(scored, key=lambda x: -x[1])


@dataclass
class QuestionResult:
    id: str
    answerable: bool
    first_hit_rank: int | None  # 1-based, among all passages (all courses)
    top_score: float
    hit_score: float | None


def score(
    questions: list[Question],
    ps: list[Passage],
    q_vectors: list[list[float]],
    p_vectors: list[list[float]],
) -> list[QuestionResult]:
    results: list[QuestionResult] = []
    for q, qv in zip(questions, q_vectors, strict=True):
        ranked = rank(qv, p_vectors)
        first = next((n for n, (i, _) in enumerate(ranked, 1) if is_hit(q, ps[i])), None)
        results.append(
            QuestionResult(
                id=q.id,
                answerable=q.source is not None,
                first_hit_rank=first,
                top_score=ranked[0][1],
                hit_score=ranked[first - 1][1] if first else None,
            )
        )
    return results


def summarize(results: list[QuestionResult]) -> dict[str, object]:
    answerable = [r for r in results if r.answerable]
    unanswerable = [r for r in results if not r.answerable]
    n = len(answerable)
    recall = {
        f"recall@{k}": round(
            sum(1 for r in answerable if r.first_hit_rank and r.first_hit_rank <= k) / n, 3
        )
        for k in KS
    }
    mrr = round(sum(1 / r.first_hit_rank for r in answerable if r.first_hit_rank) / n, 3)
    hit_scores = sorted(r.hit_score for r in answerable if r.hit_score is not None)
    no_answer_top = sorted(r.top_score for r in unanswerable)
    return {
        **recall,
        "mrr": mrr,
        "answerable": n,
        "unanswerable": len(unanswerable),
        # Score distributions, for choosing a relevance threshold later.
        "hit_score_min": round(hit_scores[0], 4) if hit_scores else None,
        "hit_score_median": round(hit_scores[len(hit_scores) // 2], 4) if hit_scores else None,
        "unanswerable_top_score_max": round(no_answer_top[-1], 4) if no_answer_top else None,
        "unanswerable_top_score_median": (
            round(no_answer_top[len(no_answer_top) // 2], 4) if no_answer_top else None
        ),
    }
