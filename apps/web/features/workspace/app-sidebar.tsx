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
import { basePathFor, workspaceNav, type WorkspaceSpace } from "./nav";

function NavItems({ space, pathname }: { space: WorkspaceSpace; pathname: string | null }) {
  const basePath = basePathFor[space];
  return (
    <SidebarMenu>
      {workspaceNav[space].map((item) => {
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
function ActiveNavItems({ space }: { space: WorkspaceSpace }) {
  return <NavItems space={space} pathname={usePathname()} />;
}

export function AppSidebar({ space, footer }: { space: WorkspaceSpace; footer?: React.ReactNode }) {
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
            <Suspense fallback={<NavItems space={space} pathname={null} />}>
              <ActiveNavItems space={space} />
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {footer ? <SidebarFooter>{footer}</SidebarFooter> : null}
      <SidebarRail />
    </Sidebar>
  );
}
