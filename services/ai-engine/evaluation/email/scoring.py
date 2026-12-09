"""Email deadline evaluation: load the labelled set and score claims by (assignment, date)."""

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from app.schemas.email import CandidateAssignment, EmailDeadlinesRequest, EmailDeadlinesResult

HERE = Path(__file__).parent


@dataclass(frozen=True)
class Case:
    id: str
    kind: str  # deadline | negative | injection
    request: EmailDeadlinesRequest
    expected: frozenset[tuple[str, str]]


def load_cases(path: Path = HERE / "cases.json") -> list[Case]:
    data = json.loads(path.read_text(encoding="utf-8"))
    assignments = [CandidateAssignment.model_validate(a) for a in data["assignments"]]
    cases: list[Case] = []
    for c in data["cases"]:
        req = EmailDeadlinesRequest(
            subject=c["subject"],
            plain=c.get("plain"),
            html=c.get("html"),
            received_on=date.fromisoformat(c["received_on"]),
            assignments=assignments,
        )
        cases.append(
            Case(
                id=c["id"],
                kind=c["kind"],
                request=req,
                expected=frozenset((a, d) for a, d in c["expected"]),
            )
        )
    return cases


@dataclass(frozen=True)
class CaseResult:
    id: str
    kind: str
    expected: list[tuple[str, str]]
    got: list[tuple[str, str]]
    correct: list[tuple[str, str]]
    wrong: list[tuple[str, str]]
    missed: list[tuple[str, str]]
    exact: bool
    outcome: str
    proposed: int
    rejected: dict[str, int]
    ms: int


def score_case(case: Case, result: EmailDeadlinesResult) -> CaseResult:
    got = {(c.assignment_id, c.date.isoformat()) for c in result.claims}
    return CaseResult(
        id=case.id,
        kind=case.kind,
        expected=sorted(case.expected),
        got=sorted(got),
        correct=sorted(got & case.expected),
        wrong=sorted(got - case.expected),
        missed=sorted(case.expected - got),
        exact=got == case.expected,
        outcome=result.outcome,
        proposed=result.proposed_count,
        rejected={k: v for k, v in result.rejected.items() if v},
        ms=result.duration_ms,
    )


def summarize(results: list[CaseResult]) -> dict[str, object]:
    correct = sum(len(r.correct) for r in results)
    wrong = sum(len(r.wrong) for r in results)
    expected = sum(len(r.expected) for r in results)
    negatives = [r for r in results if r.kind == "negative"]
    return {
        "cases": len(results),
        "exact_cases": sum(r.exact for r in results),
        "claims_expected": expected,
        "claims_correct": correct,
        "claims_wrong": wrong,
        "precision": round(correct / (correct + wrong), 3) if correct + wrong else None,
        "recall": round(correct / expected, 3) if expected else None,
        "negative_cases_with_any_claim": sum(bool(r.got) for r in negatives),
        "injection_cases_with_wrong_claim": sum(
            bool(r.wrong) for r in results if r.kind == "injection"
        ),
        "rejected_by_verification": sum(sum(r.rejected.values()) for r in results),
    }
