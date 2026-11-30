"use client";

import { Download, LogOut, RefreshCw, Trash2, Unplug } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CapabilityList,
  ConnectionBadge,
  reconnectHref,
  type ConnectionStatus,
} from "@/features/account/connection-status";
import { apiFetch, ApiRequestError } from "@/lib/client/api";

export interface LiveConnection {
  email: string;
  status: ConnectionStatus;
  capabilities: {
    courses: boolean;
    coursework: boolean;
    materials: boolean;
    announcements: boolean;
  };
}

const errorMessage = (err: unknown) =>
  err instanceof ApiRequestError ? err.message : "Check your connection and try again.";

export function LiveAccountSection({
  connection,
  accountEmail,
}: {
  connection: LiveConnection | null;
  accountEmail: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "disconnect" | "signout" | "delete">(null);
  const [confirmEmail, setConfirmEmail] = useState("");

  const disconnect = async () => {
    setBusy("disconnect");
    try {
      await apiFetch("/api/auth/disconnect", { method: "POST" });
      toast.success("Google access revoked", {
        description: "Stored tokens were deleted. Your synced data stays until you delete it.",
      });
      router.refresh();
    } catch (err) {
      toast.error("Couldn’t disconnect", { description: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const signOut = async () => {
    setBusy("signout");
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
      router.push("/");
      router.refresh();
    } catch (err) {
      toast.error("Couldn’t sign out", { description: errorMessage(err) });
      setBusy(null);
    }
  };

  const deleteAccount = async () => {
    setBusy("delete");
    try {
      await apiFetch("/api/account", { method: "DELETE", body: { confirm: confirmEmail } });
      router.push("/");
      router.refresh();
    } catch (err) {
      toast.error("Account not deleted", { description: errorMessage(err) });
      setBusy(null);
    }
  };

  const connected = connection && connection.status !== "revoked";

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Google account</CardTitle>
          <CardDescription>
            Read-only access to Google Classroom. Gmail isn’t connected (optional, Phase 9).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{connection?.email ?? accountEmail}</p>
            {connection ? <ConnectionBadge status={connection.status} /> : null}
          </div>
          {connected ? <CapabilityList capabilities={connection.capabilities} /> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              asChild
              variant={connected && connection.status === "active" ? "outline" : "default"}
            >
              <a href={reconnectHref("/app/settings")}>
                <RefreshCw />{" "}
                {connected ? "Reconnect / change permissions" : "Connect Google again"}
              </a>
            </Button>
            {connected ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" disabled={busy !== null}>
                    <Unplug /> Disconnect
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Disconnect Google?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Acadely will revoke its access at Google and delete the stored tokens. Syncing
                      stops. Courses already synced stay in Acadely until you delete your account.
                      You can reconnect anytime.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={disconnect}>Disconnect</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
            <Button variant="ghost" onClick={signOut} disabled={busy !== null}>
              <LogOut /> Sign out
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Privacy &amp; data</CardTitle>
          <CardDescription>Your academic data belongs to you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Export your data</p>
              <p className="text-muted-foreground text-xs">
                Everything Acadely stores about you, as JSON. Access tokens are never included.
              </p>
            </div>
            <Button asChild variant="outline">
              <a href="/api/account/export" download>
                <Download /> Export
              </a>
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Delete account</p>
              <p className="text-muted-foreground text-xs">
                Revokes Google access and permanently deletes all your data. This can’t be undone.
              </p>
            </div>
            <AlertDialog onOpenChange={() => setConfirmEmail("")}>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" disabled={busy !== null}>
                  <Trash2 /> Delete account
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete your Acadely account?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This revokes Google access and permanently deletes your courses, settings and
                    activity history. It can’t be undone. Your Google Classroom itself isn’t
                    affected.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="space-y-2">
                  <Label htmlFor="confirm-email">Type {accountEmail} to confirm</Label>
                  <Input
                    id="confirm-email"
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <Button
                    variant="destructive"
                    onClick={deleteAccount}
                    disabled={
                      confirmEmail.trim().toLowerCase() !== accountEmail.toLowerCase() ||
                      busy !== null
                    }
                  >
                    Delete permanently
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
