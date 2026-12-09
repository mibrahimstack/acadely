import type { Metadata } from "next";
import { Suspense } from "react";
import { getDemoContext } from "@/features/demo/demo-context";
import { DemoAccountSection } from "@/features/settings/demo-account-section";
import { SettingsForm } from "@/features/settings/settings-form";
import { PageHeader } from "@/features/workspace/page-header";
import { ListCardSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Settings" };

async function DemoSettings() {
  const { workspace, timezone } = await getDemoContext();
  return (
    <SettingsForm
      mode="demo"
      email={workspace.profile.email}
      initial={{
        displayName: workspace.profile.name,
        timezone,
        notifications: { browser: false, email: false, reminderLeadHours: 24, dailySummary: true },
        ai: { provider: "ollama", model: "granite4.2:3b" },
      }}
      accountSection={
        <DemoAccountSection
          exportData={{
            note: "Acadely demo data: sample content, not from a real account.",
            ...workspace,
          }}
        />
      }
    />
  );
}

export default function DemoSettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Profile, notifications, AI model and your data." />
      <Suspense
        fallback={
          <div className="space-y-6">
            <ListCardSkeleton rows={3} />
            <ListCardSkeleton rows={3} />
          </div>
        }
      >
        <DemoSettings />
      </Suspense>
    </>
  );
}
