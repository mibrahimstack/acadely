"""Phase 6 acceptance: kill the process mid-run, start again, and the run resumes from its
MongoDB checkpoint without repeating finished steps.

Needs MongoDB: set MONGODB_TEST_URI (scripts/check.sh and CI do). Skipped otherwise.
"""

import os
import subprocess
import sys
import time
import uuid
from pathlib import Path

import pytest
from langgraph.checkpoint.mongodb import MongoDBSaver
from pydantic import BaseModel
from pymongo import MongoClient

from app.agent.runner import run_plan
from tests.plan_child_process import request

MONGODB_URI = os.environ.get("MONGODB_TEST_URI")
ROOT = Path(__file__).resolve().parents[1]

pytestmark = pytest.mark.skipif(not MONGODB_URI, reason="MONGODB_TEST_URI not set")


class MustNotBeCalled:
    calls = 0

    @property
    def model(self) -> str:
        return "fake:plan"

    def generate_structured[T: BaseModel](self, system: str, user: str, schema: type[T]) -> T:
        self.calls += 1
        raise AssertionError("the model step finished before the kill and must not run again")


def test_a_killed_run_resumes_from_its_mongodb_checkpoint(tmp_path: Path) -> None:
    assert MONGODB_URI
    db_name = f"acadely_test_{uuid.uuid4().hex[:8]}"
    thread_id = uuid.uuid4().hex[:24]
    marker = tmp_path / "checkpointed"
    client: MongoClient[dict[str, object]] = MongoClient(MONGODB_URI)
    child = subprocess.Popen(  # noqa: S603 (fixed arguments: this interpreter and test module)
        [
            sys.executable,
            "-m",
            "tests.plan_child_process",
            MONGODB_URI,
            db_name,
            thread_id,
            str(marker),
        ],
        cwd=ROOT,
    )
    try:
        deadline = time.monotonic() + 60
        while not marker.exists():
            assert child.poll() is None, "the child process exited early"
            assert time.monotonic() < deadline, "the child never reached the model checkpoint"
            time.sleep(0.2)
        child.kill()  # SIGKILL: no cleanup, like a crashed or stopped engine
        child.wait(timeout=10)

        saver = MongoDBSaver(client, db_name=db_name)
        assert {"checkpoints", "checkpoint_writes"} <= set(client[db_name].list_collection_names())

        llm = MustNotBeCalled()
        result = run_plan(request(thread_id), llm, saver)
        assert result.status == "succeeded"
        assert llm.calls == 0
        assert [t.title for t in result.tasks] == ["Run usability tests", "Write the SRS report"]
        assert result.tasks[1].depends_on == [0]
        assert [s.node for s in result.steps] == ["propose", "validate", "approval"]
    finally:
        if child.poll() is None:
            child.kill()
        client.drop_database(db_name)
        client.close()
