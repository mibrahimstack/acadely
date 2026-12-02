"""Runs the evaluation cases against a real local model and writes a report.

Usage (from services/ai-engine, with Ollama running and the model pulled):
    python -m evaluation.run --model qwen3:1.7b

Results go to evaluation/results/<model>.json and are only ever produced by this script
against a real model run; nothing in them is typed by hand.
"""

import argparse
import json
import platform
import sys
import time
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

from app.services.analyze import PROMPT_VERSION, analyze
from app.services.llm import LlmError, OllamaClient
from evaluation.scoring import CaseScore, load_cases, score_case, summarize

RESULTS_DIR = Path(__file__).with_name("results")


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--model", required=True, help="Ollama model tag, e.g. qwen3:1.7b")
    parser.add_argument("--ollama-url", default="http://localhost:11434")
    parser.add_argument("--only", help="Run a single case id")
    args = parser.parse_args()

    llm = OllamaClient(args.ollama_url, args.model)
    cases = [c for c in load_cases() if not args.only or c.id == args.only]
    scores: list[CaseScore] = []
    errors: dict[str, str] = {}
    started = time.monotonic()
    for case in cases:
        print(f"{case.id} ...", end=" ", flush=True)
        try:
            result = analyze(case.request, llm)
        except LlmError as exc:
            errors[case.id] = f"{exc.category}: {exc}"
            print(f"error ({exc.category})")
            continue
        s = score_case(case, result)
        scores.append(s)
        print(
            f"{s.status} | req {s.matched_gold}/{s.gold_requirements} found, "
            f"{s.predicted_matching}/{s.predicted_verified} correct | {s.duration_ms / 1000:.1f}s"
        )

    report = {
        "model": args.model,
        "prompt_version": PROMPT_VERSION,
        "run_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "machine": {"platform": platform.platform(), "processor": platform.processor()},
        "total_seconds": round(time.monotonic() - started, 1),
        "summary": summarize(scores),
        "errors": errors,
        "cases": [asdict(s) for s in scores],
    }
    RESULTS_DIR.mkdir(exist_ok=True)
    out = RESULTS_DIR / f"{args.model.replace(':', '_').replace('/', '_')}.json"
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["summary"], indent=2))
    print(f"Written to {out}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
