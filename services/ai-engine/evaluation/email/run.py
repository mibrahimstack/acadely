"""Runs the email deadline evaluation against a real local model and writes a report.

Usage (from services/ai-engine, with Ollama running and the model pulled):
    python -m evaluation.email.run --model granite4.2:3b

Results go to evaluation/email/results/<model>.json and come only from this script
running the real model; nothing in them is typed by hand.
"""

import argparse
import json
import platform
import sys
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

from app.services.email_deadlines import PROMPT_VERSION, extract_deadlines
from app.services.llm import LlmError, OllamaClient
from evaluation.email.scoring import load_cases, score_case, summarize

RESULTS_DIR = Path(__file__).with_name("results")


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--model", required=True, help="Ollama model tag")
    parser.add_argument("--ollama-url", default="http://127.0.0.1:11434")
    parser.add_argument("--timeout", type=float, default=600.0)
    args = parser.parse_args()

    llm = OllamaClient(args.ollama_url, args.model, timeout_s=args.timeout)
    results = []
    for case in load_cases():
        try:
            result = extract_deadlines(case.request, llm)
        except LlmError as exc:
            print(f"{case.id}: error ({exc.category}): {exc}", file=sys.stderr)
            return 1
        r = score_case(case, result)
        print(f"{case.id}: exact={r.exact} got={r.got} expected={r.expected} ({r.ms} ms)")
        results.append(r)

    summary = summarize(results)
    report = {
        "model": args.model,
        "prompt_version": PROMPT_VERSION,
        "run_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "machine": {
            "platform": platform.platform(),
            "processor": platform.processor(),
            "python": platform.python_version(),
        },
        "summary": summary,
        "cases": [asdict(r) for r in results],
    }
    RESULTS_DIR.mkdir(exist_ok=True)
    out = RESULTS_DIR / f"{args.model.replace(':', '_').replace('/', '_')}.json"
    out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
