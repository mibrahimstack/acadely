"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { Brand } from "@/components/brand";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { workspaceNav } from "./nav";

function NavItems({ basePath, pathname }: { basePath: string; pathname: string | null }) {
  return (
    <SidebarMenu>
      {workspaceNav.map((item) => {
        const href = `${basePath}${item.href}`;
        const active = pathname !== null && (pathname === href || pathname.startsWith(`${href}/`));
        return (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
              <Link href={href} aria-current={active ? "page" : undefined}>
                <item.icon />
                <span>{item.label}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

/** Reads the current URL, which is runtime data, so it renders inside <Suspense>. */
function ActiveNavItems({ basePath }: { basePath: string }) {
  return <NavItems basePath={basePath} pathname={usePathname()} />;
}

export function AppSidebar({ basePath, footer }: { basePath: string; footer?: React.ReactNode }) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" tooltip="Acadely home">
              <Link href="/">
                <Brand />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            {/* The prerendered shell shows the menu without an active item; the active
                state streams in once the URL is known. */}
            <Suspense fallback={<NavItems basePath={basePath} pathname={null} />}>
              <ActiveNavItems basePath={basePath} />
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {footer ? <SidebarFooter>{footer}</SidebarFooter> : null}
      <SidebarRail />
    </Sidebar>
  );
}
