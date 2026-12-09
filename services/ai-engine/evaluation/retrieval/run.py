"""Runs the retrieval evaluation with a real embedding model and writes a report.

Usage (from services/ai-engine, with Ollama running and the model pulled):
    python -m evaluation.retrieval.run --model nomic-embed-text

Passages are ranked across ALL courses (no course filter), which is harder than the app,
where a question asked inside a course is filtered to it. Results go to
evaluation/retrieval/results/<model>.json and are only produced by this script against a
real model run; nothing in them is typed by hand.
"""

import argparse
import json
import platform
import sys
import time
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

from app.rag.chunking import MAX_CHARS, TARGET_CHARS
from app.rag.embeddings import OllamaEmbedder, profile_for
from app.services.llm import LlmError
from evaluation.retrieval.scoring import load_corpus, load_questions, passages, score, summarize

RESULTS_DIR = Path(__file__).with_name("results")


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--model", required=True, help="Ollama embedding model tag")
    parser.add_argument("--ollama-url", default="http://127.0.0.1:11434")
    args = parser.parse_args()

    sources = load_corpus()
    questions = load_questions(sources)
    ps = passages(sources)
    embedder = OllamaEmbedder(args.ollama_url, args.model)
    try:
        started = time.monotonic()
        p_vectors = embedder.embed_documents([(p.source.label, p.chunk.text) for p in ps])
        indexed = time.monotonic()
        q_vectors = [embedder.embed_query(q.question) for q in questions]
        finished = time.monotonic()
    except LlmError as exc:
        print(f"error ({exc.category}): {exc}", file=sys.stderr)
        return 1

    results = score(questions, ps, q_vectors, p_vectors)
    summary = summarize(results)
    report = {
        "model": args.model,
        "prompts": asdict(profile_for(args.model)),
        "dimensions": len(p_vectors[0]),
        "run_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "machine": {"platform": platform.platform(), "python": platform.python_version()},
        "chunking": {"target_chars": TARGET_CHARS, "max_chars": MAX_CHARS},
        "corpus": {"sources": len(sources), "passages": len(ps)},
        "timing_s": {
            "index_passages": round(indexed - started, 2),
            "per_query_avg": round((finished - indexed) / len(questions), 3),
        },
        "summary": summary,
        "questions": [asdict(r) for r in results],
    }
    RESULTS_DIR.mkdir(exist_ok=True)
    out = RESULTS_DIR / f"{args.model.replace(':', '_').replace('/', '_')}.json"
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
