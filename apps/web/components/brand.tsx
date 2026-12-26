import { cn } from "@/lib/utils";

/** The mark: a letter A whose crossbar is a highlighter stroke, on a chalkboard-green tile. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7! shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="6" className="fill-[oklch(0.375_0.072_168)]" />
      <path d="M5.5 17.6 26.5 16v5L5.5 22.6Z" className="fill-[oklch(0.91_0.17_103)]" />
      <path
        d="M8.5 26 16 6.5 23.5 26"
        fill="none"
        stroke="white"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 text-base font-bold tracking-tight", className)}>
      <BrandMark />
      Acadely
    </span>
  );
}
