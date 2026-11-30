import type { Metadata } from "next";
import { Suspense } from "react";
import { getLiveContext } from "@/features/app/live-context";
import { LiveAccountSection } from "@/features/settings/live-account-section";
import { SettingsForm } from "@/features/settings/settings-form";
import { PageHeader } from "@/features/workspace/page-header";
import { ListCardSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Settings" };

async function Settings() {
  const { user, connection, timezone } = await getLiveContext();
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
