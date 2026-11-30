import { cn } from "@/lib/utils";

/** Acadely wordmark: an open-book glyph over an indigo-violet gradient tile. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-[oklch(0.55_0.2_300)] text-primary-foreground shadow-sm",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
        <path
          d="M12 6.5C10.5 5.3 8.3 4.5 5 4.5v13c3.3 0 5.5.8 7 2 1.5-1.2 3.7-2 7-2v-13c-3.3 0-5.5.8-7 2Z"
          strokeLinejoin="round"
        />
        <path d="M12 6.5v13" />
      </svg>
    </span>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}>
      <BrandMark />
      Acadely
    </span>
  );
}
