"""The evaluation dataset is well-formed, and the scorer measures what it claims to."""

from app.schemas.analysis import (
    AnalysisResult,
    Evidence,
    ValidatedAmbiguity,
    ValidatedRequirement,
)
from evaluation.scoring import gold_span, load_cases, score_case, summarize


def test_every_gold_quote_occurs_exactly_once_in_its_source() -> None:
    cases = load_cases()
    assert {c.brief_case for c in cases} == {1, 2, 3, 4, 5, 6, 7, 12}
    for c in cases:
        for key in ("requirements", "deadline_mentions", "ambiguities", "forbidden"):
            for item in c.expected.get(key, []):
                gold_span(c.request, item)  # raises if missing or repeated
        for s in c.request.sources:
            for p in s.pages or []:
                assert 0 <= p.char_start <= p.char_end <= len(s.text)


def _ev(source_id: str, text: str, quote: str) -> Evidence:
    start = text.index(quote)
    return Evidence(
        source_id=source_id,
        source_label=source_id,
        quote=quote,
        char_start=start,
        char_end=start + len(quote),
        page=None,
    )


def test_scoring_matches_by_evidence_location() -> None:
    case = next(c for c in load_cases() if c.id == "06-conflicting-dates")
    text = case.request.sources[0].text
    result = AnalysisResult(
        assignment_id=case.id,
        source_version_id="eval",
        verification_status="needs_clarification",
        requirements=[
            # Overlaps the gold span "Solve problems 1 through 8 from section 6.2".
            ValidatedRequirement(
                text="Do problems 1-8",
                type="deliverable",
                verification="verified",
                evidence=_ev("description", text, "problems 1 through 8"),
            ),
            # Verified but not a gold requirement -> lowers precision.
            ValidatedRequirement(
                text="Problem set 5",
                type="other",
                verification="verified",
                evidence=_ev("description", text, "Problem Set 5"),
            ),
            ValidatedRequirement(
                text="Invented",
                type="other",
                verification="rejected",
                evidence=None,
                rejection_reason="not found",
            ),
        ],
        deadline_mentions=[_ev("description", text, "moved to April 14")],
        ambiguities=[
            ValidatedAmbiguity(
                question="Which date?",
                evidence=_ev("description", text, "the due date has been moved to April 14"),
            )
        ],
        missing_fields=[],
        validation=[],
        injection_findings=[],
        model="fake",
        prompt_version="x",
        duration_ms=10,
        proposed_count=3,
        rejected_count=1,
    )
    s = score_case(case, result)
    assert (s.matched_gold, s.gold_requirements) == (1, 2)
    assert (s.predicted_matching, s.predicted_verified) == (1, 2)
    assert s.missed_gold == ["Show all your work"]
    assert s.unmatched_predictions == ["other: Problem Set 5"]
    assert (s.deadline_found, s.ambiguity_found) == (1, 1)
    assert s.citations_valid == s.citations_checked == 4
    assert s.status_ok and not s.missing_fields_ok  # gradingCriteria expected missing
    summary = summarize([s])
    assert summary["requirement_recall"] == 0.5
    assert summary["requirement_precision"] == 0.5
