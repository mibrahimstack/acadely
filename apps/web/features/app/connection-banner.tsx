import { errorGuidance, type GoogleErrorCategory } from "@acadely/google";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reconnectHref } from "@/features/account/connection-status";
import type { ConnectionView } from "@/lib/server/views";

/** Shown above every /app page when the Google connection needs the student's attention. */
export function ConnectionBanner({ connection }: { connection: ConnectionView | null }) {
  if (connection && connection.status === "active") return null;

  let title = "Google isn’t connected";
  let detail = "Connect Google Classroom to sync your courses.";
  if (connection?.status === "needs_reauth") {
    title = "Your Google connection needs to be renewed";
    detail =
      connection.lastErrorCategory === "no_refresh_token"
        ? "Google didn’t grant offline access, so Acadely can’t sync in the background. Reconnect to fix it."
        : errorGuidance.invalid_grant.action;
  } else if (connection?.status === "error") {
    const category = connection.lastErrorCategory as GoogleErrorCategory | null;
    const g = category && category in errorGuidance ? errorGuidance[category] : null;
    title = g?.title ?? "Google access problem";
    detail = g?.action ?? "Reconnect your Google account.";
  } else if (connection?.status === "revoked") {
    title = "Google is disconnected";
    detail = "Syncing is stopped. Your synced data is still here until you delete it.";
  }

  return (
    <div
      role="alert"
      className="bg-warning-soft text-warning flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5 text-sm"
    >
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        <span className="font-medium">{title}.</span>{" "}
        <span className="text-foreground/80">{detail}</span>
      </p>
      <Button asChild size="sm" variant="outline" className="bg-background">
        <a href={reconnectHref()}>
          {connection?.status === "revoked" || !connection ? "Connect Google" : "Reconnect"}
        </a>
      </Button>
    </div>
  );
}
