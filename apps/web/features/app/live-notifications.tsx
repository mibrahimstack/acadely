"use client";

import type { NotificationItem } from "@acadely/shared-types";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { NotificationsMenu } from "@/features/workspace/notifications-menu";
import { apiFetch } from "@/lib/client/api";

const POLL_MS = 60_000;
const KEY = ["notifications"];

interface NotificationsResponse {
  notifications: NotificationItem[];
  unread: number;
}

/**
 * The signed-in notifications menu. Notifications are created by the worker in the
 * background; this polls for them every minute and when the tab regains focus. With
 * browser notifications on (and permitted), new unread ones also appear as system pop-ups,
 * but only while an Acadely tab is open: there is no push service.
 */
export function LiveNotificationsMenu({
  initial,
  initialUnread,
  now,
  browserNotifications,
}: {
  initial: NotificationItem[];
  initialUnread: number;
  now: string;
  browserNotifications: boolean;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => apiFetch<NotificationsResponse>("/api/notifications"),
    initialData: { notifications: initial, unread: initialUnread },
    // The server's clock, so relative times render the same on the server and the client.
    initialDataUpdatedAt: Date.parse(now),
    refetchInterval: POLL_MS,
  });
  const { notifications, unread } = query.data;

  // Pop up only notifications that arrive while this tab is open, each once.
  const seen = useRef(new Set(initial.map((n) => n.id)));
  useEffect(() => {
    const fresh = notifications.filter((n) => !n.read && !seen.current.has(n.id));
    for (const n of notifications) seen.current.add(n.id);
    if (
      !browserNotifications ||
      !fresh.length ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    for (const n of fresh) new Notification(n.title, { body: n.message, tag: n.id });
  }, [notifications, browserNotifications]);

  const update = (fn: (d: NotificationsResponse) => NotificationsResponse) =>
    queryClient.setQueryData<NotificationsResponse>(KEY, (d) => (d ? fn(d) : d));

  const markRead = (id: string) => {
    const target = notifications.find((n) => n.id === id);
    if (!target || target.read) return;
    update((d) => ({
      notifications: d.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
      unread: Math.max(0, d.unread - 1),
    }));
    apiFetch(`/api/notifications/${id}/read`, { method: "PATCH" }).catch(() =>
      queryClient.invalidateQueries({ queryKey: KEY }),
    );
  };

  const markAllRead = () => {
    update((d) => ({
      notifications: d.notifications.map((n) => ({ ...n, read: true })),
      unread: 0,
    }));
    apiFetch("/api/notifications/read-all", { method: "POST" }).catch(() =>
      queryClient.invalidateQueries({ queryKey: KEY }),
    );
  };

  return (
    <NotificationsMenu
      items={notifications}
      unreadCount={unread}
      basePath="/app"
      now={query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toISOString() : now}
      onMarkRead={markRead}
      onMarkAllRead={markAllRead}
    />
  );
}
