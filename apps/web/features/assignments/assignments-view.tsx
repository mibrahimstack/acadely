"use client";

import type { AssignmentSummary, CourseSummary } from "@acadely/shared-types";
import { SearchX, Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { AssignmentCard } from "./assignment-card";
import { applyFilters, filtersToParams, parseFilters, type AssignmentFilters } from "./filtering";

interface Option<T extends string> {
  value: T;
  label: string;
}

const statusOptions: Option<AssignmentFilters["status"]>[] = [
  { value: "active", label: "Active" },
  { value: "review", label: "Needs review" },
  { value: "done", label: "Turned in / done" },
  { value: "all", label: "All statuses" },
];
const dueOptions: Option<AssignmentFilters["due"]>[] = [
  { value: "any", label: "Any deadline" },
  { value: "overdue", label: "Overdue" },
  { value: "week", label: "Due within 7 days" },
  { value: "none", label: "No due date" },
];
const sortOptions: Option<AssignmentFilters["sort"]>[] = [
  { value: "due", label: "Sort: due date" },
  { value: "updated", label: "Sort: recently updated" },
  { value: "title", label: "Sort: title" },
];

function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger aria-label={label} className={cn("w-full xl:w-40", className)}>
        {/* Explicit label so the value renders before the option list mounts (SSR). */}
        <SelectValue>{options.find((o) => o.value === value)?.label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function AssignmentsView({
  items,
  courses,
  basePath,
  now,
  timezone,
}: {
  items: AssignmentSummary[];
  courses: CourseSummary[];
  basePath: string;
  now: string;
  timezone: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = parseFilters(new URLSearchParams(params.toString()));
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const courseNames = useMemo(() => new Map(courses.map((c) => [c.id, c.name])), [courses]);
  const visible = applyFilters(items, filters, new Date(now), timezone, courseNames);
  const isDefault = filtersToParams(filters).toString() === "";

  const update = (patch: Partial<AssignmentFilters>) => {
    const qs = filtersToParams({ ...filters, ...patch }).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <div className="settle space-y-4">
      <div role="search" className="flex flex-col gap-2 xl:flex-row xl:items-center">
        <div className="relative flex-1">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            placeholder="Search by title or course"
            aria-label="Search assignments"
            className="pl-8"
            defaultValue={filters.q}
            onChange={(e) => update({ q: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:flex">
          <FilterSelect
            label="Course"
            value={filters.course}
            options={[
              { value: "all", label: "All courses" },
              ...courses.map((c) => ({ value: c.id, label: c.name })),
            ]}
            onChange={(v) => update({ course: v })}
            className="xl:w-48"
          />
          <FilterSelect
            label="Status"
            value={filters.status}
            options={statusOptions}
            onChange={(v) => update({ status: v })}
          />
          <FilterSelect
            label="Deadline"
            value={filters.due}
            options={dueOptions}
            onChange={(v) => update({ due: v })}
          />
          <FilterSelect
            label="Sort by"
            value={filters.sort}
            options={sortOptions}
            onChange={(v) => update({ sort: v })}
          />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-muted-foreground text-sm" aria-live="polite">
          {visible.length} of {items.length} assignments
        </p>
        {!isDefault ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.replace(pathname, { scroll: false })}
          >
            <X /> Clear filters
          </Button>
        ) : null}
      </div>

      {visible.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {visible.map((a) => (
            <li key={a.id} className="grid">
              <AssignmentCard
                a={a}
                course={courseById.get(a.courseId)}
                basePath={basePath}
                now={now}
                timezone={timezone}
              />
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <SearchX className="text-muted-foreground size-8" aria-hidden />
          <div className="space-y-1">
            <p className="font-medium">No assignments match these filters</p>
            <p className="text-muted-foreground text-sm">
              Try a different search or clear the filters.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.replace(pathname, { scroll: false })}
            disabled={isDefault}
          >
            Clear filters
          </Button>
        </div>
      )}
    </div>
  );
}
