"use client";

import type { NotificationItem } from "@acadely/shared-types";
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CalendarRange,
  FilePlus2,
  GitCompareArrows,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RelativeTime } from "@/features/workspace/relative-time";
import { cn } from "@/lib/utils";

const icons: Record<NotificationItem["type"], typeof Bell> = {
  deadline_reminder: CalendarClock,
  assignment_detected: FilePlus2,
  deadline_changed: CalendarClock,
  review_required: GitCompareArrows,
  integration_failed: AlertTriangle,
  daily_summary: CalendarRange,
};

/** Demo: read state lives in this browser tab only. */
export function DemoNotificationsMenu({
  initial,
  basePath,
  now,
}: {
  initial: NotificationItem[];
  basePath: string;
  now: string;
}) {
  const [items, setItems] = useState(initial);
  return (
    <NotificationsMenu
      items={items}
      basePath={basePath}
      now={now}
      onMarkAllRead={() => setItems((xs) => xs.map((n) => ({ ...n, read: true })))}
      onMarkRead={(id) => setItems((xs) => xs.map((n) => (n.id === id ? { ...n, read: true } : n)))}
    />
  );
}

export function NotificationsMenu({
  items,
  basePath,
  now,
  onMarkRead,
  onMarkAllRead,
  unreadCount,
}: {
  items: NotificationItem[];
  basePath: string;
  now: string;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  /** Total unread, when more exist than are listed. Defaults to the listed unread items. */
  unreadCount?: number;
}) {
  const unread = unreadCount ?? items.filter((n) => !n.read).length;
  const markAllRead = onMarkAllRead;
  const markRead = onMarkRead;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell className="size-4" />
          {unread > 0 ? (
            <span className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full text-[10px] font-semibold">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-medium">Notifications</p>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={markAllRead}
            disabled={!unread}
          >
            Mark all read
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="text-muted-foreground px-4 py-8 text-center text-sm">
            You’re all caught up.
          </p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {items.map((n) => {
              const Icon = icons[n.type];
              const content = (
                <div className="flex gap-3 px-4 py-3">
                  <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className={cn("text-sm", !n.read && "font-medium")}>{n.title}</p>
                    <p className="text-muted-foreground text-xs">{n.message}</p>
                    <p className="text-muted-foreground text-xs">
                      <RelativeTime iso={n.createdAt} now={now} />
                    </p>
                  </div>
                  {!n.read ? (
                    <span
                      className="bg-primary mt-1.5 size-2 shrink-0 rounded-full"
                      aria-label="Unread"
                    />
                  ) : null}
                </div>
              );
              return (
                <li key={n.id}>
                  {n.relatedAssignmentId ? (
                    <Link
                      href={`${basePath}/assignments/${n.relatedAssignmentId}`}
                      onClick={() => markRead(n.id)}
                      className="hover:bg-muted/60 focus-visible:bg-muted/60 block outline-none"
                    >
                      {content}
                    </Link>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
