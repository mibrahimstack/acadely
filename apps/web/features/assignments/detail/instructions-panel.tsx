"use client";

import type {
  Ambiguity,
  AssignmentAnalysis,
  MissingField,
  Requirement,
} from "@acadely/shared-types";
import { CircleHelp, FileQuestion, Quote } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { requirementTypeLabel } from "../labels";
import { segmentText } from "./highlight";

const DESCRIPTION_SOURCE = "Classroom description";

const verificationTone: Record<Requirement["verification"], string> = {
  verified: "bg-success-soft text-success",
  unverified: "bg-muted text-muted-foreground",
  rejected: "bg-destructive-soft text-destructive",
  needs_clarification: "bg-warning-soft text-warning",
};
const verificationText: Record<Requirement["verification"], string> = {
  verified: "Verified quote",
  unverified: "No evidence",
  rejected: "Rejected",
  needs_clarification: "Needs clarification",
};

/**
 * Side-by-side: the original instructions exactly as retrieved (never rewritten) and the
 * AI's interpretation. Selecting a requirement highlights the quote it's based on.
 */
export function InstructionsPanel({
  description,
  analysis,
  onClarify,
}: {
  description: string | null;
  analysis: AssignmentAnalysis | null;
  /** Omitted where clarifications can't be stored yet; the questions still show. */
  onClarify?: (ambiguity: Ambiguity) => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const requirements = analysis?.requirements ?? [];
  const spans = requirements
    .filter((r) => r.evidence?.sourceLabel === DESCRIPTION_SOURCE)
    .map((r) => ({ id: r.id, start: r.evidence!.charStart, end: r.evidence!.charEnd }));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="lg:sticky lg:top-20 lg:self-start">
        <CardHeader>
          <CardTitle>Original instructions</CardTitle>
          <CardDescription>
            Exactly as retrieved from the source. Highlights mark quoted evidence.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {description ? (
            <p className="text-sm leading-relaxed whitespace-pre-wrap">
              {segmentText(description, spans).map((seg, i) =>
                seg.ids.length ? (
                  <mark
                    key={i}
                    className={cn(
                      // No horizontal padding: adjacent segments of overlapping quotes would split words.
                      "rounded-sm text-inherit transition-colors",
                      activeId && seg.ids.includes(activeId)
                        ? "bg-primary/25 ring-primary/40 ring-1"
                        : "bg-accent",
                    )}
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <span key={i}>{seg.text}</span>
                ),
              )}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">The source has no description.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>AI interpretation</CardTitle>
          <CardDescription>
            {analysis
              ? `${requirements.length} requirement${requirements.length === 1 ? "" : "s"} found by ${analysis.model}, each backed by an exact quote.${analysis.rejectedCount ? ` ${analysis.rejectedCount} more proposed without a matching quote were dropped.` : ""}`
              : "Not analyzed. No interpretation is shown without an analysis."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {requirements.length ? (
            <ul className="space-y-2" aria-label="Extracted requirements">
              {requirements.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-pressed={activeId === r.id}
                    onClick={() => setActiveId(r.id)}
                    onMouseEnter={() => setActiveId(r.id)}
                    onFocus={() => setActiveId(r.id)}
                    className={cn(
                      "w-full rounded-lg border p-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      activeId === r.id ? "border-primary/40 bg-accent/50" : "hover:bg-muted/50",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-[10px]">
                        {requirementTypeLabel[r.type]}
                      </Badge>
                      <Badge
                        className={cn(
                          "border-transparent text-[10px]",
                          verificationTone[r.verification],
                        )}
                      >
                        {verificationText[r.verification]}
                      </Badge>
                    </div>
                    <p className="mt-2 text-sm font-medium">{r.text}</p>
                    {r.evidence ? (
                      <p className="text-muted-foreground mt-1.5 flex gap-1.5 text-xs">
                        <Quote className="mt-0.5 size-3 shrink-0" aria-hidden />
                        <span>
                          “{r.evidence.quote}”: {r.evidence.sourceLabel}
                          {r.evidence.page ? `, p. ${r.evidence.page}` : ""}
                        </span>
                      </p>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {analysis?.missingFields.length ? (
            <MissingFields fields={analysis.missingFields} />
          ) : null}
          {analysis?.ambiguities.length ? (
            <Ambiguities items={analysis.ambiguities} onClarify={onClarify} />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function MissingFields({ fields }: { fields: MissingField[] }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <FileQuestion className="text-muted-foreground size-4" aria-hidden /> Not in the source
      </h3>
      <ul className="space-y-2">
        {fields.map((f) => (
          <li key={f.field} className="bg-muted/50 rounded-lg p-3 text-sm">
            <p className="font-medium">{f.label}: unknown</p>
            <p className="text-muted-foreground text-xs">{f.explanation}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Ambiguities({
  items,
  onClarify,
}: {
  items: Ambiguity[];
  onClarify?: (a: Ambiguity) => void;
}) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <CircleHelp className="text-warning size-4" aria-hidden /> Needs your clarification
      </h3>
      <ul className="space-y-2">
        {items.map((q) => (
          <li
            key={q.id}
            className="border-warning/30 bg-warning-soft/40 space-y-2 rounded-lg border p-3 text-sm"
          >
            <p>{q.question}</p>
            {q.evidence ? (
              <p className="text-muted-foreground text-xs">Source: “{q.evidence.quote}”</p>
            ) : null}
            {onClarify ? (
              <button
                type="button"
                onClick={() => onClarify(q)}
                className="text-primary text-xs font-medium underline-offset-4 hover:underline"
              >
                Add your clarification
              </button>
            ) : (
              <p className="text-muted-foreground text-xs">Ask your instructor to confirm.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
