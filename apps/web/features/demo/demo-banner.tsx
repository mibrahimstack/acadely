import { FlaskConical } from "lucide-react";
import Link from "next/link";

/** Shown on every /demo page. Demo data must never be mistaken for a real account. */
export function DemoBanner() {
  return (
    <div
      role="status"
      className="bg-highlight text-highlight-foreground flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b px-4 py-2 text-center text-xs sm:text-sm"
    >
      <span className="flex items-center gap-1.5 font-semibold">
        <FlaskConical className="size-4" aria-hidden />
        Demo mode
      </span>
      <span>Everything here is sample data, not from a Google account. Changes aren’t saved.</span>
      <Link href="/" className="font-medium underline underline-offset-4">
        Exit demo
      </Link>
    </div>
  );
}
