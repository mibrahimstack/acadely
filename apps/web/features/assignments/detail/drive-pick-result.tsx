"use client";

import { CheckCheck, FileQuestion } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { describeOutcome, outcomeFromQuery } from "@/lib/drive-pick-outcome";

/** What happened after the student came back from Google's file picker. */
export function DrivePickResult() {
  const outcome = outcomeFromQuery(useSearchParams());
  if (!outcome) return null;
  const { ok, title, lines } = describeOutcome(outcome);
  const Icon = ok ? CheckCheck : FileQuestion;
  return (
    <Alert className={ok ? undefined : "border-warning/40"}>
      <Icon className={ok ? "text-success" : "text-warning"} />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </AlertDescription>
    </Alert>
  );
}
