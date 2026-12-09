"use client";

import { Mail, RefreshCw, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RelativeTime } from "@/features/workspace/relative-time";
import { apiFetch, ApiRequestError } from "@/lib/client/api";

export interface GmailView {
  /** Google granted read-only Gmail access. */
  granted: boolean;
  enabled: boolean;
  domains: string[];
  /** Suggested domain: the Google Workspace domain of the signed-in account. */
  suggestedDomain: string | null;
  lookbackDays: number;
  lastScan: {
    at: string;
    status: "succeeded" | "failed" | "skipped";
    errorCategory: string | null;
    processed: number;
    withDeadline: number;
  } | null;
  openConflicts: number;
}

export const connectGmailHref = "/api/auth/google?intent=connect_gmail&returnTo=%2Fapp%2Fsettings";

const CONNECT_ERROR: Record<string, string> = {
  access_denied: "Gmail access wasn’t granted. Nothing changed.",
  account_mismatch:
    "You chose a different Google account. Connect Gmail with the account you signed in with.",
};

const SCAN_ERROR: Record<string, string> = {
  not_granted: "Gmail access isn’t granted.",
  no_account: "Google isn’t connected.",
  invalid_grant: "Google access expired. Reconnect Google.",
  permission_denied:
    "Google refused access to Gmail: the Gmail API may not be enabled in the Google Cloud project, or your school blocks it.",
  llm_unavailable: "The local AI model isn’t running. It will be retried.",
  model_not_installed: "The configured AI model isn’t installed in Ollama.",
  ai_engine_unreachable: "The AI engine isn’t running. It will be retried.",
  ai_engine_timeout: "The AI engine took too long. It will be retried.",
  rate_limited: "Google asked to slow down. It will be retried.",
  unavailable: "Gmail was unavailable. It will be retried.",
  network: "Gmail couldn’t be reached. It will be retried.",
};

const errorMessage = (err: unknown) =>
  err instanceof ApiRequestError ? err.message : "Check your connection and try again.";

/**
 * Optional, off by default. Reads only mail from the student's school domains, newest 30
 * days; stores ids, senders, dates and the quotes behind any deadline found, never bodies.
 */
export function GmailSection({ gmail, now }: { gmail: GmailView; now: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const connectError = params.get("gmailError");
  const [enabled, setEnabled] = useState(gmail.enabled || (!gmail.domains.length && gmail.granted));
  const [domains, setDomains] = useState(
    (gmail.domains.length
      ? gmail.domains
      : gmail.suggestedDomain
        ? [gmail.suggestedDomain]
        : []
    ).join(", "),
  );
  const [busy, setBusy] = useState<null | "save" | "scan" | "delete">(null);

  const save = async () => {
    setBusy("save");
    try {
      await apiFetch("/api/gmail/settings", {
        method: "PUT",
        body: {
          enabled,
          domains: domains
            .split(/[\s,]+/)
            .map((d) => d.trim())
            .filter(Boolean),
        },
      });
      toast.success(enabled ? "Gmail checks on" : "Gmail checks off", {
        description: enabled ? "A check of recent school email has been queued." : undefined,
      });
      router.refresh();
    } catch (err) {
      toast.error("Couldn’t save", { description: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const scan = async () => {
    setBusy("scan");
    try {
      await apiFetch("/api/gmail/scan", { method: "POST" });
      toast.success("Check queued", { description: "Results appear here when it finishes." });
    } catch (err) {
      toast.error("Couldn’t start a check", { description: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("delete");
    try {
      await apiFetch("/api/gmail/data", { method: "DELETE" });
      toast.success("Email data deleted", {
        description: "Gmail checks are off. Classroom data is unchanged.",
      });
      setEnabled(false);
      router.refresh();
    } catch (err) {
      toast.error("Couldn’t delete", { description: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const last = gmail.lastScan;
  return (
    <Card id="gmail">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail className="size-4" aria-hidden /> School email (Gmail)
          <Badge variant="secondary">Optional</Badge>
        </CardTitle>
        <CardDescription>
          Finds deadlines your teachers state by email and compares them with Classroom. Only mail
          from the domains you list, from the last {gmail.lookbackDays} days, is read. Email text is
          never stored: only the sender, the date and the exact sentences that state a deadline.
          When an email and Classroom disagree, you choose which is right.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {connectError ? (
          <Alert variant="destructive">
            <AlertTitle>Gmail wasn’t connected</AlertTitle>
            <AlertDescription>
              {CONNECT_ERROR[connectError] ?? `Google returned an error (${connectError}).`}
            </AlertDescription>
          </Alert>
        ) : null}
        {!gmail.granted ? (
          <div className="space-y-2">
            <p className="text-muted-foreground text-sm">
              Google will ask you to allow read-only access to Gmail. You can turn it off and delete
              what was stored at any time.
            </p>
            <Button asChild>
              <a href={connectGmailHref}>
                <Mail /> Connect Gmail
              </a>
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Switch id="gmail-enabled" checked={enabled} onCheckedChange={setEnabled} />
              <Label htmlFor="gmail-enabled">Check school email for deadlines</Label>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gmail-domains">School email domains</Label>
              <Input
                id="gmail-domains"
                value={domains}
                onChange={(e) => setDomains(e.target.value)}
                placeholder="school.edu"
                aria-describedby="gmail-domains-help"
              />
              <p id="gmail-domains-help" className="text-muted-foreground text-xs">
                Separate several with commas. Mail from other senders is never read. Up to 5.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={save} disabled={busy !== null}>
                Save
              </Button>
              {gmail.enabled ? (
                <Button variant="outline" onClick={scan} disabled={busy !== null}>
                  <RefreshCw /> Check now
                </Button>
              ) : null}
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" disabled={busy !== null}>
                    <Trash2 /> Delete email data
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete email data?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Turns Gmail checks off and permanently deletes every email record, deadline
                      found in email, email conflict, and any deadline you chose from an email.
                      Google’s permission stays until you disconnect Google.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
            <p className="text-muted-foreground text-sm" data-testid="gmail-last-scan">
              {last ? (
                <>
                  Last check <RelativeTime iso={last.at} now={now} />:{" "}
                  {last.status === "succeeded"
                    ? `${last.processed} new email${last.processed === 1 ? "" : "s"} read, ${last.withDeadline} with a deadline.`
                    : last.status === "skipped"
                      ? (SCAN_ERROR[last.errorCategory ?? ""] ?? "skipped.")
                      : (SCAN_ERROR[last.errorCategory ?? ""] ??
                        `failed (${last.errorCategory ?? "unknown"}).`)}
                </>
              ) : gmail.enabled ? (
                "No check has run yet."
              ) : (
                "Off."
              )}
              {gmail.openConflicts
                ? ` ${gmail.openConflicts} deadline conflict${gmail.openConflicts === 1 ? "" : "s"} need${gmail.openConflicts === 1 ? "s" : ""} your decision.`
                : ""}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
