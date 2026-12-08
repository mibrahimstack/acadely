"""Child process for test_plan_kill_resume.py (not a test module).

Runs a planning thread against real MongoDB, then hangs right after the model step has been
checkpointed, so the test can kill this process mid-run.

Usage: python -m tests.plan_child_process <mongodb_uri> <db_name> <thread_id> <marker_file>
"""

import sys
import time
from pathlib import Path
from typing import Any

from langgraph.checkpoint.mongodb import MongoDBSaver
from pydantic import BaseModel
from pymongo import MongoClient

from app.agent import plan_graph
from app.agent.runner import run_plan
from app.schemas.plan import ModelPlan, PlanRequirement, PlanRunRequest

USER = "a" * 24
REQUIREMENTS = [
    PlanRequirement(id="r1", text="A complete SRS report", type="deliverable"),
    PlanRequirement(id="r2", text="Usability testing", type="deliverable"),
]
PLAN = ModelPlan.model_validate(
    {
        "tasks": [
            {
                "title": "Run usability tests",
                "requirements": ["R2"],
                "after": [],
                "kind": "required",
            },
            {
                "title": "Write the SRS report",
                "requirements": ["R1"],
                "after": [1],
                "kind": "required",
            },
        ]
    }
)


class ScriptedLlm:
    @property
    def model(self) -> str:
        return "fake:plan"

    def generate_structured[T: BaseModel](self, system: str, user: str, schema: type[T]) -> T:
        return PLAN  # type: ignore[return-value]


def request(thread_id: str) -> PlanRunRequest:
    return PlanRunRequest(
        thread_id=thread_id,
        user_id=USER,
        assignment_id="c" * 24,
        title="SRS",
        requirements=REQUIREMENTS,
    )


def main() -> None:
    uri, db_name, thread_id, marker = sys.argv[1:5]

    def hang(*_: Any) -> Any:
        # The model step's result is already in MongoDB when the next node starts.
        Path(marker).write_text("model step checkpointed", encoding="utf-8")
        time.sleep(600)

    plan_graph.validate_plan = hang  # type: ignore[assignment]
    saver = MongoDBSaver(MongoClient(uri), db_name=db_name)
    run_plan(request(thread_id), ScriptedLlm(), saver)


if __name__ == "__main__":
    main()
