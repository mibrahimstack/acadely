import { CheckCircle2, CircleHelp, Clock, Quote } from "lucide-react";

/**
 * Static illustration of the assignment view, built from markup rather than a screenshot.
 * Labeled as demo content. It shows the core idea: every requirement points at its quote.
 */
export function ProductPreview() {
  return (
    <figure className="relative">
      <div
        aria-hidden
        className="from-primary/25 absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-tr via-[oklch(0.7_0.15_300/0.18)] to-transparent blur-2xl"
      />
      <div className="bg-card overflow-hidden rounded-2xl border shadow-xl shadow-black/5">
        <div className="bg-muted/50 flex items-center gap-2 border-b px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-[#ff5f57]" />
          <span className="size-2.5 rounded-full bg-[#febc2e]" />
          <span className="size-2.5 rounded-full bg-[#28c840]" />
          <span className="text-muted-foreground ml-3 text-xs">
            Project 2: Comparing classification algorithms
          </span>
        </div>
        <div className="grid gap-4 p-4 text-left sm:grid-cols-2 sm:p-5">
          <div className="space-y-2">
            <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
              Original instructions
            </p>
            <p className="text-sm leading-relaxed">
              Implement and evaluate three classification algorithms.{" "}
              <mark className="bg-primary/20 ring-primary/40 rounded-sm px-0.5 text-inherit ring-1">
                Use Python with scikit-learn.
              </mark>{" "}
              Report accuracy, precision and recall{" "}
              <mark className="bg-accent rounded-sm px-0.5 text-inherit">
                using 5-fold cross-validation
              </mark>
              . Submit a notebook and a report.
            </p>
            <p className="text-muted-foreground flex items-center gap-1.5 pt-1 text-xs">
              <Clock className="size-3.5" aria-hidden /> Fri, Dec 4, 11:59 PM · in 4 days
            </p>
          </div>
          <div className="space-y-2">
            <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
              AI interpretation
            </p>
            <div className="border-primary/40 bg-accent/40 rounded-lg border p-3">
              <p className="text-success flex items-center gap-1 text-[11px] font-medium">
                <CheckCircle2 className="size-3" aria-hidden /> Verified quote
              </p>
              <p className="mt-1 text-sm font-medium">Language: Python (scikit-learn)</p>
              <p className="text-muted-foreground mt-1 flex gap-1 text-xs">
                <Quote className="mt-0.5 size-3 shrink-0" aria-hidden /> “Use Python with
                scikit-learn.”
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-warning flex items-center gap-1 text-[11px] font-medium">
                <CircleHelp className="size-3" aria-hidden /> Not in the source
              </p>
              <p className="mt-1 text-sm font-medium">Grading criteria: unknown</p>
              <p className="text-muted-foreground mt-1 text-xs">
                No rubric attached. Acadely won’t invent one.
              </p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="text-muted-foreground mt-3 text-center text-xs">
        Illustration with demo content
      </figcaption>
    </figure>
  );
}
