"use client";

import type { Conflict } from "@acadely/shared-types";
import { GitCompareArrows } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

/** Two sources disagree. The student decides; Acadely never picks silently. */
export function ConflictsPanel({
  conflicts,
  onResolve,
}: {
  conflicts: Conflict[];
  onResolve: (conflictId: string, candidateIndex: number) => void;
}) {
  const open = conflicts.filter((c) => c.status === "open");
  if (!open.length) return null;
  return (
    <div className="space-y-4">
      {open.map((c) => (
        <ConflictCard key={c.id} conflict={c} onResolve={onResolve} />
      ))}
    </div>
  );
}

function ConflictCard({
  conflict,
  onResolve,
}: {
  conflict: Conflict;
  onResolve: (id: string, i: number) => void;
}) {
  const [choice, setChoice] = useState<string>("");
  return (
    <Card className="border-warning/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <GitCompareArrows className="text-warning size-4" aria-hidden />
          Sources disagree: {conflict.label}
        </CardTitle>
        <CardDescription>
          Both values are kept. Choose the one that’s correct; nothing changes until you do.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <RadioGroup
          value={choice}
          onValueChange={setChoice}
          aria-label={`Choose the correct ${conflict.label.toLowerCase()}`}
        >
          {conflict.candidates.map((cand, i) => (
            <Label
              key={i}
              htmlFor={`${conflict.id}-${i}`}
              className="has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent/40 flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
            >
              <RadioGroupItem id={`${conflict.id}-${i}`} value={String(i)} className="mt-0.5" />
              <span className="space-y-1">
                <span className="block text-sm font-medium">{cand.value}</span>
                <span className="text-muted-foreground block text-xs">
                  {cand.sourceLabel}: “{cand.evidence.quote}”
                </span>
              </span>
            </Label>
          ))}
        </RadioGroup>
        <Button
          size="sm"
          disabled={choice === ""}
          onClick={() => onResolve(conflict.id, Number(choice))}
        >
          Use selected value
        </Button>
      </CardContent>
    </Card>
  );
}
