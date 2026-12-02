from datetime import date

from app.schemas.analysis import (
    AnalyzeRequest,
    ModelExtraction,
    ProposedQuote,
    ProposedRequirement,
    SourceDocument,
    StructuredDue,
)
from app.services.analyze import analyze
from app.services.dates import TextDate, dates_in, days_apart
from tests.test_analyze import FakeLlm


def test_reads_unambiguous_calendar_dates() -> None:
    assert dates_in("Due Friday, March 6 at 11:59 PM") == [TextDate(3, 6, None)]
    assert dates_in("moved to Apr. 14th, 2026") == [TextDate(4, 14, 2026)]
    assert dates_in("by the 3rd of December") == [TextDate(12, 3, None)]
    assert dates_in("on 21 Sept") == [TextDate(9, 21, None)]


def test_skips_dates_that_would_need_a_guess() -> None:
    assert dates_in("due 4/5") == []  # April 5 or May 4 depends on the locale
    assert dates_in("due Friday at 5 pm") == []  # no calendar date
    assert dates_in("you may submit early") == []


def test_distance_handles_year_boundaries_and_impossible_dates() -> None:
    assert days_apart(TextDate(1, 2, None), date(2026, 12, 31)) == 2
    assert days_apart(TextDate(3, 7, None), date(2026, 3, 6)) == 1
    assert days_apart(TextDate(2, 30, None), date(2026, 3, 1)) is None


def _run(text: str, mention: str, due_date: str) -> tuple[str, list[str], str]:
    req = AnalyzeRequest(
        assignment_id="a",
        source_version_id="v",
        title="PS5",
        structured_due=StructuredDue(date=due_date, time="23:59:00", timezone="UTC", instant=None),
        sources=[SourceDocument(id="description", label="d", kind="description", text=text)],
    )
    llm = FakeLlm(
        ModelExtraction(
            requirements=[
                ProposedRequirement(
                    text="Solve problems",
                    type="deliverable",
                    quote="Solve problems 1 through 8",
                    source_id="description",
                )
            ],
            deadline_mentions=[ProposedQuote(quote=mention, source_id="description")],
            ambiguities=[],
        )
    )
    r = analyze(req, llm)
    due_check = next(c for c in r.validation if c.name == "Due date")
    return r.verification_status, [a.question for a in r.ambiguities], due_check.detail


def test_a_text_date_that_disagrees_with_classroom_needs_the_student() -> None:
    text = "Solve problems 1 through 8. Note: the due date has been moved to April 14 because of the holiday."
    status, questions, detail = _run(text, "the due date has been moved to April 14", "2026-04-10")
    assert status == "needs_clarification"
    assert questions == [
        "Classroom's due date is 2026-04-10, but the instructions give a different date. Which one applies?"
    ]
    assert "differs" in detail


def test_a_one_day_gap_is_a_time_zone_difference_not_a_conflict() -> None:
    text = "Solve problems 1 through 8. Due Friday, March 6 at 11:59 PM."
    status, questions, detail = _run(text, "Due Friday, March 6 at 11:59 PM", "2026-03-07")
    assert status == "analyzed" and questions == []
    assert "agrees" in detail
