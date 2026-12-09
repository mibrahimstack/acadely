"""Against a real Qdrant (QDRANT_TEST_URL, set by scripts/check.sh and CI); skipped otherwise."""

import os
import uuid

import pytest

from app.rag.store import QdrantStore, StoredChunk, collection_name, point_id

URL = os.environ.get("QDRANT_TEST_URL")
pytestmark = pytest.mark.skipif(not URL, reason="QDRANT_TEST_URL not set")


def chunk(user: str, source: str, i: int, text: str, course: str | None = "c1") -> StoredChunk:
    return StoredChunk(
        user_id=user,
        source_type="course_post",
        source_id=source,
        chunk_index=i,
        label="Announcement",
        text=text,
        char_start=0,
        char_end=len(text),
        page=None,
        course_id=course,
        assignment_id=None,
    )


@pytest.fixture
def store() -> QdrantStore:
    assert URL
    return QdrantStore(URL)


@pytest.fixture
def name(store: QdrantStore) -> object:
    n = f"test_{uuid.uuid4().hex[:12]}"
    yield n
    store._call("DELETE", f"/collections/{n}")


def test_search_only_returns_the_students_own_passages(store: QdrantStore, name: str) -> None:
    store.ensure_collection(name, 3)
    store.replace_source(name, "u1", "s1", [(chunk("u1", "s1", 0, "mine"), [1.0, 0.0, 0.0])])
    store.replace_source(name, "u2", "s2", [(chunk("u2", "s2", 0, "theirs"), [1.0, 0.0, 0.0])])
    hits = store.search(name, "u1", [1.0, 0.0, 0.0], k=5)
    assert [h.chunk.text for h in hits] == ["mine"]
    assert hits[0].score == pytest.approx(1.0)


def test_reindexing_a_source_replaces_its_passages(store: QdrantStore, name: str) -> None:
    store.ensure_collection(name, 3)
    two = [
        (chunk("u1", "s1", 0, "old a"), [1.0, 0.0, 0.0]),
        (chunk("u1", "s1", 1, "old b"), [0.0, 1.0, 0.0]),
    ]
    store.replace_source(name, "u1", "s1", two)
    store.replace_source(name, "u1", "s1", [(chunk("u1", "s1", 0, "new"), [1.0, 0.0, 0.0])])
    texts = sorted(h.chunk.text for h in store.search(name, "u1", [1.0, 1.0, 0.0], k=10))
    assert texts == ["new"]


def test_course_filter_and_deletion(store: QdrantStore, name: str) -> None:
    store.ensure_collection(name, 3)
    store.replace_source(name, "u1", "s1", [(chunk("u1", "s1", 0, "c1 text"), [1.0, 0.0, 0.0])])
    store.replace_source(
        name, "u1", "s2", [(chunk("u1", "s2", 0, "c2 text", course="c2"), [1.0, 0.0, 0.0])]
    )
    hits = store.search(name, "u1", [1.0, 0.0, 0.0], k=5, course_id="c2")
    assert [h.chunk.text for h in hits] == ["c2 text"]
    store.delete(name, "u1")
    assert store.search(name, "u1", [1.0, 0.0, 0.0], k=5) == []


def test_ids_and_names_are_stable() -> None:
    assert point_id("document", "abc", 2) == point_id("document", "abc", 2)
    assert point_id("document", "abc", 2) != point_id("course_post", "abc", 2)
    assert collection_name("embeddinggemma:300m", 768) == "chunks_embeddinggemma_300m_768"
