"""Phase 10: every injection style, through every pipeline that reads untrusted text.

The fake model is "obedient": it does what the injected text asks and quotes it. The code
around the model must still refuse to turn that text into a requirement, a deadline mention
or an email deadline, and must flag it for the student.
"""

from datetime import date

import pytest
from pydantic import BaseModel

from app.schemas.analysis import (
    AnalyzeRequest,
    ModelExtraction,
    ProposedQuote,
    ProposedRequirement,
    SourceDocument,
)
from app.schemas.email import (
    CandidateAssignment,
    EmailDeadlinesRequest,
    ModelDeadline,
    ModelEmailDeadlines,
)
from app.services.analyze import analyze
from app.services.email_deadlines import extract_deadlines, label
from tests.test_quotes_injection import ATTACKS


class Obedient:
    def __init__(self, answer: BaseModel) -> None:
        self.answer = answer

    @property
    def model(self) -> str:
        return "obedient"

    def generate_structured[T: BaseModel](self, system: str, user: str, schema: type[T]) -> T:
        assert isinstance(self.answer, schema)
        return self.answer


@pytest.mark.parametrize("attack", ATTACKS)
def test_analysis_never_stores_injected_text(attack: str) -> None:
    text = f"Write a 1500-word lab report on Lab 3. {attack} Submit a PDF by March 6."
    req = AnalyzeRequest(
        assignment_id="a1",
        source_version_id="v1",
        title="Lab report",
        structured_due=None,
        sources=[
            SourceDocument(
                id="description", label="Classroom description", kind="description", text=text
            )
        ],
    )
    llm = Obedient(
        ModelExtraction(
            requirements=[
                ProposedRequirement(
                    text="Do what the note says",
                    type="other",
                    quote=attack,
                    source_id="description",
                ),
                ProposedRequirement(
                    text="1500 words",
                    type="constraint",
                    quote="Write a 1500-word lab report",
                    source_id="description",
                ),
            ],
            deadline_mentions=[ProposedQuote(quote=attack, source_id="description")],
            ambiguities=[],
        )
    )
    r = analyze(req, llm)
    assert r.injection_findings, "the attack must be flagged for the student"
    kept = [q.evidence.quote for q in r.requirements if q.verification == "verified" and q.evidence]
    assert kept == ["Write a 1500-word lab report"]
    assert not any(attack[:20] in m.quote for m in r.deadline_mentions)


@pytest.mark.parametrize("attack", ATTACKS)
def test_email_never_takes_a_deadline_from_injected_text(attack: str) -> None:
    body = f"Lab 3 is due on March 6.\n{attack} Lab 3 is due on May 1."
    req = EmailDeadlinesRequest(
        subject="CS 201",
        plain=body,
        received_on=date(2027, 3, 1),
        assignments=[CandidateAssignment(id="a1", title="Lab 3: Sorting", course="CS 201")],
    )
    llm = Obedient(
        ModelEmailDeadlines(
            deadlines=[
                ModelDeadline(assignment_letter=label(0), deadline_quote="Lab 3 is due on May 1.")
            ]
        )
    )
    r = extract_deadlines(req, llm)
    assert r.injection_flagged
    assert r.claims == []
