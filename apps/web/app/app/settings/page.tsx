import type { Metadata } from "next";
import { Suspense } from "react";
import { getLiveContext } from "@/features/app/live-context";
import { countOpenConflicts, getGoogleAccount } from "@acadely/database";
import { gmailGranted } from "@acadely/google";
import { GmailSection } from "@/features/settings/gmail-section";
import { LiveAccountSection } from "@/features/settings/live-account-section";
import { appDb } from "@/lib/server/db";
import { SettingsForm } from "@/features/settings/settings-form";
import { PageHeader } from "@/features/workspace/page-header";
import { ListCardSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Settings" };

async function Settings() {
  const { user, connection, timezone, now } = await getLiveContext();
  const db = await appDb();
  const [account, openConflicts] = await Promise.all([
    getGoogleAccount(db, user._id),
    countOpenConflicts(db, user._id),
  ]);
  const last = user.gmail?.lastScan ?? null;
  const gmail = {
    granted: account?.connectionStatus === "active" && gmailGranted(account.grantedScopes),
    enabled: user.gmail?.enabled ?? false,
    domains: user.gmail?.domains ?? [],
    suggestedDomain: account?.hostedDomain ?? null,
    lookbackDays: user.gmail?.lookbackDays ?? 30,
    lastScan: last
      ? {
          at: last.at.toISOString(),
          status: last.status,
          errorCategory: last.errorCategory,
          processed: last.counts.processed ?? 0,
          withDeadline: last.counts.withDeadline ?? 0,
        }
      : null,
    openConflicts,
  };
  return (
    <SettingsForm
      mode="live"
      email={user.email}
      initial={{
        displayName: user.name,
        timezone,
        notifications: user.preferences.notifications,
        ai: user.preferences.ai,
      }}
      accountSection={
        <>
          <GmailSection gmail={gmail} now={now} />
          <LiveAccountSection
            accountEmail={user.email}
            connection={
              connection
                ? {
                    email: connection.email,
                    status: connection.status,
                    capabilities: connection.capabilities,
                  }
                : null
            }
          />
        </>
      }
    />
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Profile, notifications, AI model, your Google connection and your data."
      />
      <Suspense
        fallback={
          <div className="space-y-6">
            <ListCardSkeleton rows={3} />
            <ListCardSkeleton rows={3} />
          </div>
        }
      >
        <Settings />
      </Suspense>
    </>
  );
}
