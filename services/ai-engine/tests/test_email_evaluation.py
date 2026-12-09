from datetime import date

from app.schemas.email import EmailClaim, EmailDeadlinesResult
from app.services.dates import dates_in
from app.services.email_deadlines import email_text
from evaluation.email.scoring import load_cases, score_case, summarize


def result(*claims: tuple[str, str]) -> EmailDeadlinesResult:
    return EmailDeadlinesResult(
        outcome="deadline_found" if claims else "no_deadline",
        claims=[
            EmailClaim(
                assignment_id=a,
                assignment_quote="q",
                deadline_quote="q",
                date=date.fromisoformat(d),
            )
            for a, d in claims
        ],
        proposed_count=len(claims),
        rejected={},
        injection_flagged=False,
        truncated=False,
        model="fake",
        prompt_version="email-v1",
        duration_ms=1,
    )


def test_dataset_is_consistent() -> None:
    cases = load_cases()
    assert len(cases) >= 12 and len({c.id for c in cases}) == len(cases)
    ids = {a.id for a in cases[0].request.assignments}
    for c in cases:
        text, _ = email_text(c.request)
        assert all(a in ids for a, _ in c.expected), c.id
        assert (c.kind == "negative") == (not c.expected), c.id
        # Every expected date is written in the email in a form the date reader understands.
        found = {(td.month, td.day) for td in dates_in(text)}
        for _, d in c.expected:
            day = date.fromisoformat(d)
            assert (day.month, day.day) in found, c.id


def test_scoring_counts_correct_wrong_and_missed() -> None:
    cases = {c.id: c for c in load_cases()}
    two = score_case(cases["two_assignments"], result(("a4", "2027-03-04"), ("a5", "2027-03-12")))
    assert two.correct == [("a4", "2027-03-04")]
    assert two.wrong == [("a5", "2027-03-12")]
    assert two.missed == [("a5", "2027-03-11")]
    assert not two.exact
    neg = score_case(cases["newsletter"], result())
    assert neg.exact
    s = summarize([two, neg])
    assert s["precision"] == 0.5 and s["recall"] == 0.5 and s["exact_cases"] == 1
    assert s["negative_cases_with_any_claim"] == 0
