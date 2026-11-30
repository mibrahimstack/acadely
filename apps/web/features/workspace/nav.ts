import { CalendarDays, LayoutDashboard, ListChecks, Settings, type LucideIcon } from "lucide-react";

export interface NavItem {
  label: string;
  /** Path relative to the workspace base (e.g. "/demo"). */
  href: string;
  icon: LucideIcon;
}

/**
 * Only pages that exist are listed. Courses, Assistant and Activity join the navigation
 * in the phases that implement them (3, 7 and 6); no link leads to a placeholder.
 */
export const workspaceNav: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Assignments", href: "/assignments", icon: ListChecks },
  { label: "Calendar", href: "/calendar", icon: CalendarDays },
  { label: "Settings", href: "/settings", icon: Settings },
];
