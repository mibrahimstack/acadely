import { cn } from "@/lib/utils";

/**
 * Static illustration of the core idea, built from markup rather than a screenshot: every finding
 * sits beside the sentence that proves it, and what the source doesn't say stays unknown.
 * Labeled as demo content. The marker sweeps line by line on load (globals.css); with reduced
 * motion, or without CSS animations, it is simply complete.
 */
const lines: { before?: string; quote: string; after?: string; label: string; finding: string }[] =
  [
    {
      before: "Implement and evaluate ",
      quote: "three classification algorithms",
      after: ".",
      label: "Deliverable",
      finding: "Three algorithms, compared",
    },
    {
      quote: "Use Python with scikit-learn.",
      label: "Language",
      finding: "Python, scikit-learn",
    },
    {
      before: "Report accuracy, precision and recall ",
      quote: "using 5-fold cross-validation",
      after: ".",
      label: "Method",
      finding: "5-fold cross-validation",
    },
  ];

const FIRST = 500;
const STEP = 750;
const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as React.CSSProperties;

export function ProductPreview() {
  const row = "grid gap-2 sm:grid-cols-[minmax(0,1.35fr)_2.5rem_minmax(0,1fr)] sm:gap-0";
  return (
    <figure>
      <div className="bg-card overflow-hidden rounded-lg border shadow-[0_1px_0_var(--border),0_18px_40px_-24px_oklch(0.275_0.048_170/0.45)]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b px-5 py-4 sm:px-7">
          <p className="font-semibold">Project 2: Comparing classification algorithms</p>
          <p className="text-muted-foreground text-sm">CS 301, due Friday 11:59 PM</p>
        </div>
        <div className={cn(row, "text-muted-foreground px-5 pt-5 text-sm max-sm:hidden sm:px-7")}>
          <p>What the teacher wrote</p>
          <span />
          <p>What Acadely found</p>
        </div>
        <ul className="px-5 pt-2 pb-3 sm:px-7">
          {lines.map((l, i) => {
            const at = FIRST + i * STEP;
            return (
              <li key={l.label} className={cn(row, "group items-center py-3.5")}>
                <p className="text-[1.05rem] leading-relaxed">
                  {l.before}
                  <mark className="marker marker-sweep" style={delay(at)}>
                    {l.quote}
                  </mark>
                  {l.after}
                </p>
                <span
                  aria-hidden
                  className="line-draw bg-foreground/35 mx-2 h-px max-sm:hidden"
                  style={delay(at + 450)}
                />
                <div className="note-in max-sm:border-l-2 max-sm:pl-3" style={delay(at + 600)}>
                  <p className="text-muted-foreground text-xs">{l.label}</p>
                  <p className="font-semibold">{l.finding}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <div
          className={cn(row, "note-in bg-muted/60 items-center border-t px-5 py-4 sm:px-7")}
          style={delay(FIRST + lines.length * STEP + 250)}
        >
          <p className="text-muted-foreground">Nothing here about how it’s graded.</p>
          <span />
          <div>
            <p className="text-muted-foreground text-xs">Grading criteria</p>
            <p className="text-warning font-semibold">Unknown, so it says unknown</p>
          </div>
        </div>
      </div>
      <figcaption className="text-muted-foreground mt-3 text-xs">
        Illustration with demo content
      </figcaption>
    </figure>
  );
}
