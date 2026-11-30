import { Check, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type ConnectionStatus = "active" | "needs_reauth" | "revoked" | "error";

const statusStyle: Record<ConnectionStatus, { label: string; className: string }> = {
  active: { label: "Connected", className: "bg-success-soft text-success" },
  needs_reauth: { label: "Reconnect needed", className: "bg-warning-soft text-warning" },
  error: { label: "Access problem", className: "bg-destructive-soft text-destructive" },
  revoked: { label: "Disconnected", className: "bg-muted text-muted-foreground" },
};

export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const s = statusStyle[status];
  return <Badge className={cn("border-transparent", s.className)}>{s.label}</Badge>;
}

const capabilityLabels = {
  courses: "See your courses",
  coursework: "See your coursework and submission status",
  materials: "See course materials",
  announcements: "See announcements",
} as const;

/** What the student actually granted on Google's consent screen (not what was requested). */
export function CapabilityList({
  capabilities,
}: {
  capabilities: Record<keyof typeof capabilityLabels, boolean>;
}) {
  return (
    <ul className="space-y-1.5 text-sm" aria-label="Classroom permissions">
      {(Object.keys(capabilityLabels) as (keyof typeof capabilityLabels)[]).map((key) => (
        <li key={key} className="flex items-center gap-2">
          {capabilities[key] ? (
            <Check className="text-success size-4" aria-label="Granted" />
          ) : (
            <X className="text-muted-foreground size-4" aria-label="Not granted" />
          )}
          <span className={cn(!capabilities[key] && "text-muted-foreground")}>
            {capabilityLabels[key]}
            {!capabilities[key] ? " (not granted)" : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function reconnectHref(returnTo = "/app/dashboard"): string {
  return `/api/auth/google?intent=reconnect&returnTo=${encodeURIComponent(returnTo)}`;
}
