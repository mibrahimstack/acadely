import { Bell } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { TimezoneCookie } from "@/components/timezone-cookie";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { DemoBanner } from "@/features/demo/demo-banner";
import { getDemoContext } from "@/features/demo/demo-context";
import { AppSidebar } from "@/features/workspace/app-sidebar";
import { DemoNotificationsMenu } from "@/features/workspace/notifications-menu";

export const metadata: Metadata = {
  title: { default: "Demo", template: "%s · Demo · Acadely" },
  robots: { index: false },
};

async function DemoNotifications() {
  const { workspace, now } = await getDemoContext();
  return <DemoNotificationsMenu initial={workspace.notifications} basePath="/demo" now={now} />;
}

export default function DemoLayout({ children }: LayoutProps<"/demo">) {
  return (
    <SidebarProvider>
      <TimezoneCookie />
      <AppSidebar space="demo" />
      {/* SidebarInset renders the page's <main> landmark; min-w-0 stops wide content from
          stretching it past the viewport (flex items default to min-width: auto). */}
      <SidebarInset id="main" tabIndex={-1} className="min-w-0 outline-none">
        <DemoBanner />
        <header className="bg-background/80 sticky top-0 z-10 flex h-14 items-center gap-2 border-b px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 h-4! self-center!" />
          <span className="text-sm font-medium">Workspace</span>
          <Badge variant="outline" className="text-info border-info/30">
            Sample data
          </Badge>
          <div className="ml-auto flex items-center gap-1">
            <Suspense
              fallback={
                <Button variant="ghost" size="icon" disabled aria-label="Notifications loading">
                  <Bell className="size-4" />
                </Button>
              }
            >
              <DemoNotifications />
            </Suspense>
            <ThemeToggle />
          </div>
        </header>
        <div className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 md:p-8">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
