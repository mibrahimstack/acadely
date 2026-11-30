import {
  CalendarDays,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  /** Path relative to the workspace base (e.g. "/demo"). */
  href: string;
  icon: LucideIcon;
}

export type WorkspaceSpace = "demo" | "app";

/**
 * Only pages that exist are listed. Assistant and Activity join in Phases 7 and 6.
 */
export const workspaceNav: Record<WorkspaceSpace, NavItem[]> = {
  demo: [
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { label: "Assignments", href: "/assignments", icon: ListChecks },
    { label: "Calendar", href: "/calendar", icon: CalendarDays },
    { label: "Settings", href: "/settings", icon: Settings },
  ],
  app: [
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { label: "Assignments", href: "/assignments", icon: ListChecks },
    { label: "Calendar", href: "/calendar", icon: CalendarDays },
    { label: "Courses", href: "/courses", icon: GraduationCap },
    { label: "Settings", href: "/settings", icon: Settings },
  ],
};

export const basePathFor: Record<WorkspaceSpace, string> = { demo: "/demo", app: "/app" };
