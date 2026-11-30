import { History } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { relativeTimeLabel } from "@/features/workspace/relative-time";

export interface HistoryEntry {
  version: number;
  retrievedAt: string;
  changes: string[];
}

/**
 * Every distinct version of the source Acadely has seen, newest first. Old versions are kept
 * unchanged, so a student can see exactly what a teacher edited and when Acadely noticed.
 */
export function HistoryPanel({ history, now }: { history: HistoryEntry[]; now: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="text-muted-foreground size-4" aria-hidden /> Change history
        </CardTitle>
        <CardDescription>
          Each version of this assignment as Acadely retrieved it from Classroom. Earlier versions
          are kept, never overwritten.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {history.map((h) => (
            <li key={h.version} className="flex gap-3">
              <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums">
                v{h.version}
              </span>
              <div className="min-w-0 space-y-1">
                <ul className="space-y-0.5 text-sm">
                  {h.changes.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
                <p className="text-muted-foreground text-xs">
                  Retrieved{" "}
                  <time dateTime={h.retrievedAt}>{relativeTimeLabel(h.retrievedAt, now)}</time>
                </p>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
