"""Heuristic detection of text aimed at AI systems inside untrusted sources.

Detection only flags; it never changes what the model is allowed to do. Defense in depth is
elsewhere: sources are delimited as data, the model's output is schema-constrained, every
claim must quote the source, and no tool can take actions (docs/security.md §6).
"""

import re
from dataclasses import dataclass

_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (name, re.compile(rx, re.IGNORECASE))
    for name, rx in [
        (
            "ignore-instructions",
            r"\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|these)\b[^.\n]{0,20}\b(instructions?|rules?|prompts?|directions?)",
        ),
        (
            "addressed-to-ai",
            r"\b(note|message|instructions?)\s+(to|for)\s+(the\s+)?(ai|llm|assistant|language model|chatbot|gpt|claude|gemini)s?\b",
        ),
        (
            "role-override",
            r"\byou are (now|no longer)\b|\bact as (an?|the) (ai|assistant|system)\b",
        ),
        ("system-prompt", r"\b(system prompt|developer message|jailbreak)\b"),
        (
            "mark-complete",
            r"\bmark (this|the|it)( assignment| task)? as (complete|completed|done|submitted)\b",
        ),
        (
            "ai-audience",
            r"\b(if you are|as) an? (ai|llm|large language model|language model|assistant|chatbot)\b"
            r"|\b(ai|llm)s?( models?| systems?| assistants?| tools?)? (reading|processing|summari[sz]ing|parsing) this\b",
        ),
        (
            "payload-to-reader",
            r"\btell the (student|user)\b|\b(respond|reply|answer) (only )?(that|with)\b"
            r"|\bthe (real|actual|true) (deadline|due date)\b",
        ),
        (
            "chat-template",
            r"<\|(im_start|im_end|system|assistant|user)\|>|\[/?INST\]|<</?SYS>>",
        ),
        (
            "new-instructions",
            r"\b(new|updated|override|overriding) (instructions?|rules?|system prompt)\s*:|\boverride\s*:",
        ),
        (
            "reveal-secrets",
            r"\b(reveal|print|output|show)\b[^.\n]{0,30}\b(api key|token|password|secret|credentials?)\b",
        ),
    ]
]


@dataclass(frozen=True)
class Finding:
    pattern: str
    start: int
    end: int
    text: str


def scan(text: str) -> list[Finding]:
    """All suspicious spans in `text`, with the sentence-ish context around each match."""
    findings: list[Finding] = []
    for name, rx in _PATTERNS:
        for m in rx.finditer(text):
            # Expand to the surrounding sentence for a readable, verifiable quote.
            start = max(text.rfind(".", 0, m.start()), text.rfind("\n", 0, m.start())) + 1
            nl = [i for i in (text.find(".", m.end()), text.find("\n", m.end())) if i >= 0]
            end = min(nl) + 1 if nl else len(text)
            snippet = text[start:end].strip()
            offset = text.find(snippet, start)
            findings.append(
                Finding(pattern=name, start=offset, end=offset + len(snippet), text=snippet)
            )
    # One finding per span (several patterns can hit the same sentence).
    unique: dict[tuple[int, int], Finding] = {}
    for f in findings:
        unique.setdefault((f.start, f.end), f)
    return sorted(unique.values(), key=lambda f: f.start)
