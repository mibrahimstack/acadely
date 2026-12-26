import { countUnreadNotifications, listNotifications } from "@acadely/database";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { TimezoneCookie } from "@/components/timezone-cookie";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectionBanner } from "@/features/app/connection-banner";
import { getLiveContext } from "@/features/app/live-context";
import { LiveNotificationsMenu } from "@/features/app/live-notifications";
import { UserMenu } from "@/features/app/user-menu";
import { AppSidebar } from "@/features/workspace/app-sidebar";
import { appDb } from "@/lib/server/db";
import { notificationView } from "@/lib/server/views";

export const metadata: Metadata = {
  title: { default: "Workspace", template: "%s · Acadely" },
  robots: { index: false },
};

/** Session-dependent parts stream in behind <Suspense>; the shell stays static. */
async function Banner() {
  const { connection } = await getLiveContext();
  return <ConnectionBanner connection={connection} />;
}

async function Notifications() {
  const { user, now } = await getLiveContext();
  const db = await appDb();
  const [items, unread] = await Promise.all([
    listNotifications(db, user._id),
    countUnreadNotifications(db, user._id),
  ]);
  return (
    <LiveNotificationsMenu
      initial={items.map(notificationView)}
      initialUnread={unread}
      now={now}
      browserNotifications={user.preferences.notifications.browser}
    />
  );
}

async function Account() {
  const { user } = await getLiveContext();
  return <UserMenu name={user.name} email={user.email} image={user.profileImage} />;
}

export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <SidebarProvider>
      <TimezoneCookie report />
      <AppSidebar space="app" />
      <SidebarInset id="main" tabIndex={-1} className="min-w-0 outline-none">
        <Suspense fallback={null}>
          <Banner />
        </Suspense>
        <header className="bg-background/80 sticky top-0 z-10 flex h-14 items-center gap-2 border-b px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 h-4! self-center!" />
          <span className="text-sm font-medium">Workspace</span>
          <div className="ml-auto flex items-center gap-1">
            <Suspense fallback={<Skeleton className="size-8 rounded-md" />}>
              <Notifications />
            </Suspense>
            <ThemeToggle />
            <Suspense fallback={<Skeleton className="size-7 rounded-full" />}>
              <Account />
            </Suspense>
          </div>
        </header>
        <div className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 md:p-8">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
