"use client";

import * as React from "react";
import { cn } from "cn";
import { Progress as ProgressPrimitive } from "radix-ui";

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        "relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted",
        className,
      )}
      {...props}
    >
      {/* Acadely addition: the wrapper grows once on load; the indicator tracks the value. */}
      <span className="grow-in flex size-full flex-1">
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className="size-full flex-1 bg-primary transition-transform duration-500"
          style={{ transform: `translateX(-${100 - (value || 0)}%)` }}
        />
      </span>
    </ProgressPrimitive.Root>
  );
}

export { Progress };
