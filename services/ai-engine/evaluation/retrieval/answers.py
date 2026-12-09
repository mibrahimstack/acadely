"""Runs the full assistant path (Qdrant + embeddings + model + quote check) on the labelled set.

Usage (from services/ai-engine, with Ollama and Qdrant running):
    python -m evaluation.retrieval.answers --embed embeddinggemma:300m --model granite4.2:3b

The synthetic corpus is indexed under a throwaway user id, which is deleted afterwards.
Questions are asked within their course, as in the app. Scored per question:
- answerable: answered, and at least one citation overlaps the gold quote's span;
- unanswerable: refused with the "not in your materials" message;
- every citation: source text at its offsets equals its quote (resolves to a real chunk).
Results go to evaluation/retrieval/results/answers_<model>.json, produced only by this script.
"""

import argparse
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from app.rag.answer import PROMPT_VERSION, answer, min_score
from app.rag.chunking import chunk_text
from app.rag.embeddings import OllamaEmbedder
from app.rag.store import QdrantStore, StoredChunk, collection_name
from app.services.llm import LlmError, OllamaClient
from evaluation.retrieval.scoring import load_corpus, load_questions

RESULTS_DIR = Path(__file__).with_name("results")
EVAL_USER = "evaluation-synthetic-user"
# Fixed so runs are comparable; the synthetic corpus has no posting dates.
TODAY = "2026-11-20"


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--embed", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--ollama-url", default="http://127.0.0.1:11434")
    parser.add_argument("--qdrant-url", default="http://127.0.0.1:6333")
    parser.add_argument("--only", help="Comma-separated question ids")
    args = parser.parse_args()

    sources = load_corpus()
    by_id = {s.id: s for s in sources}
    questions = [
        q for q in load_questions(sources) if not args.only or q.id in args.only.split(",")
    ]
    store = QdrantStore(args.qdrant_url)
    embedder = OllamaEmbedder(args.ollama_url, args.embed)
    llm = OllamaClient(args.ollama_url, args.model)

    name = ""
    for s in sources:
        chunks = chunk_text(s.text, s.pages)
        vectors = embedder.embed_documents([(s.label, c.text) for c in chunks])
        name = collection_name(args.embed, len(vectors[0]))
        store.ensure_collection(name, len(vectors[0]))
        items = [
            (
                StoredChunk(
                    user_id=EVAL_USER,
                    source_type=s.type,
                    source_id=s.id,
                    chunk_index=c.index,
                    label=s.label,
                    text=c.text,
                    char_start=c.char_start,
                    char_end=c.char_end,
                    page=c.page,
                    course_id=s.course,
                    assignment_id=None,
                ),
                v,
            )
            for c, v in zip(chunks, vectors, strict=True)
        ]
        store.replace_source(name, EVAL_USER, s.id, items)

    rows: list[dict[str, object]] = []
    try:
        for q in questions:
            print(f"{q.id} ...", end=" ", flush=True)
            started = time.monotonic()
            try:
                a = answer(
                    q.question,
                    user_id=EVAL_USER,
                    course_id=q.course,
                    store=store,
                    embedder=embedder,
                    llm=llm,
                    today=TODAY,
                )
            except LlmError as exc:
                rows.append({"id": q.id, "error": f"{exc.category}: {exc}"})
                print(f"error ({exc.category})")
                continue
            cites = [c for s in a.segments for c in s.citations]
            resolves = all(
                by_id[c.chunk.source_id].text[c.char_start : c.char_end] == c.quote for c in cites
            )
            gold = bool(
                q.span
                and any(
                    c.chunk.source_id == q.source
                    and c.char_start < q.span[1]
                    and q.span[0] < c.char_end
                    for c in cites
                )
            )
            correct = gold if q.source else a.status == "not_in_materials"
            rows.append(
                {
                    "id": q.id,
                    "answerable": q.source is not None,
                    "status": a.status,
                    "correct": correct,
                    "cites_gold": gold,
                    "citations": len(cites),
                    "citations_resolve": resolves,
                    "rejected_citations": a.rejected_citations,
                    "retrieved": len(a.retrieved),
                    "answer": a.message,
                    "seconds": round(time.monotonic() - started, 1),
                }
            )
            print(f"{a.status} correct={correct} ({rows[-1]['seconds']}s)")
    finally:
        store.delete(name, EVAL_USER)

    scored = [r for r in rows if "error" not in r]
    ans = [r for r in scored if r["answerable"]]
    una = [r for r in scored if not r["answerable"]]
    summary = {
        "answered_with_gold_citation": f"{sum(bool(r['correct']) for r in ans)}/{len(ans)}",
        "answerable_wrongly_refused": sum(r["status"] == "not_in_materials" for r in ans),
        "unanswerable_refused": f"{sum(bool(r['correct']) for r in una)}/{len(una)}",
        "all_citations_resolve": all(bool(r["citations_resolve"]) for r in scored),
        "rejected_citations_total": sum(int(str(r["rejected_citations"])) for r in scored),
        "errors": len(rows) - len(scored),
    }
    report = {
        "embedding_model": args.embed,
        "model": args.model,
        "prompt_version": PROMPT_VERSION,
        "relevance_floor": min_score(args.embed),
        "run_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "summary": summary,
        "questions": rows,
    }
    RESULTS_DIR.mkdir(exist_ok=True)
    out = RESULTS_DIR / f"answers_{args.model.replace(':', '_').replace('/', '_')}.json"
    if not args.only:
        out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {out}")
    print(json.dumps(summary, indent=2))
    return 0 if not summary["errors"] else 1


if __name__ == "__main__":
    sys.exit(main())
