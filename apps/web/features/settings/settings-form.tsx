"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { reminderLeadHours, settingsSchema, type Settings } from "@acadely/validation";
import { Download, Link2, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { writeTimezoneCookie } from "@/components/timezone-cookie";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

function leadLabel(h: number): string {
  return h < 24
    ? `${h} hour${h === 1 ? "" : "s"} before`
    : `${h / 24} day${h === 24 ? "" : "s"} before`;
}

function timeZones(): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes("UTC") ? zones : ["UTC", ...zones];
}

export function SettingsForm({
  initial,
  email,
  demo,
  exportData,
}: {
  initial: Settings;
  email: string;
  demo: boolean;
  /** JSON-serializable data offered for download by "Export data". */
  exportData: unknown;
}) {
  const router = useRouter();
  const zones = useMemo(() => timeZones(), []);
  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | "unsupported" | null
  >(null);
  const form = useForm<Settings>({
    resolver: zodResolver(settingsSchema),
    defaultValues: initial,
    mode: "onBlur",
  });
  const { register, control, handleSubmit, formState } = form;

  const onSubmit = (values: Settings) => {
    // The time zone takes effect immediately: it's stored in a cookie the server reads.
    if (values.timezone !== initial.timezone) {
      writeTimezoneCookie(values.timezone, true);
      router.refresh();
    }
    form.reset(values);
    toast.success("Settings saved", {
      description: demo
        ? "Demo mode: only the time zone is kept (in this browser). Other settings reset on reload."
        : undefined,
    });
  };

  const requestBrowserPermission = async (enabled: boolean) => {
    if (!enabled) return true;
    if (!("Notification" in window)) {
      setBrowserPermission("unsupported");
      return false;
    }
    const result = await Notification.requestPermission();
    setBrowserPermission(result);
    return result === "granted";
  };

  const downloadExport = () => {
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = demo ? "acadely-demo-export.json" : "acadely-export.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>How Acadely addresses you and shows times.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field data-invalid={!!formState.errors.displayName}>
              <FieldLabel htmlFor="displayName">Display name</FieldLabel>
              <Input
                id="displayName"
                autoComplete="name"
                defaultValue={initial.displayName}
                aria-invalid={!!formState.errors.displayName}
                {...register("displayName")}
              />
              <FieldError errors={[formState.errors.displayName]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input id="email" value={email} readOnly disabled />
              <FieldDescription>
                From your Google account. Change it in Google, not here.
              </FieldDescription>
            </Field>
            <Controller
              control={control}
              name="timezone"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="timezone">Time zone</FieldLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      id="timezone"
                      className="w-full sm:w-80"
                      aria-invalid={fieldState.invalid}
                    >
                      {/* Explicit label so the value renders before the option list mounts (SSR). */}
                      <SelectValue>{field.value.replaceAll("_", " ")}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="max-h-80">
                      {zones.map((z) => (
                        <SelectItem key={z} value={z}>
                          {z.replaceAll("_", " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    All deadlines are shown in this zone. Detected from your browser until you
                    change it.
                  </FieldDescription>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
          <CardDescription>
            In-app notifications are always on. Reminders are scheduled from Phase 8.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Controller
              control={control}
              name="notifications.browser"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="notif-browser">Browser notifications</FieldLabel>
                    <FieldDescription>
                      {browserPermission === "denied"
                        ? "Your browser blocked notifications for this site. Allow them in the browser's site settings."
                        : browserPermission === "unsupported"
                          ? "This browser doesn't support notifications."
                          : "Asks your browser for permission when you turn this on."}
                    </FieldDescription>
                  </FieldContent>
                  <Switch
                    id="notif-browser"
                    checked={field.value}
                    onCheckedChange={async (v) =>
                      field.onChange(v && (await requestBrowserPermission(v)))
                    }
                  />
                </Field>
              )}
            />
            <Controller
              control={control}
              name="notifications.email"
              render={({ field }) => (
                <Field orientation="horizontal" data-disabled>
                  <FieldContent>
                    <FieldLabel htmlFor="notif-email">
                      Email notifications <Badge variant="secondary">Phase 8</Badge>
                    </FieldLabel>
                    <FieldDescription>
                      Not available yet. Email delivery is built with deadline monitoring.
                    </FieldDescription>
                  </FieldContent>
                  <Switch id="notif-email" checked={field.value} disabled />
                </Field>
              )}
            />
            <Controller
              control={control}
              name="notifications.reminderLeadHours"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="lead">Remind me before a deadline</FieldLabel>
                  <Select
                    value={String(field.value)}
                    onValueChange={(v) => field.onChange(Number(v))}
                  >
                    <SelectTrigger id="lead" className="w-full sm:w-56">
                      <SelectValue>{leadLabel(field.value)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {reminderLeadHours.map((h) => (
                        <SelectItem key={h} value={String(h)}>
                          {leadLabel(h)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />
            <Controller
              control={control}
              name="notifications.dailySummary"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="daily">Daily summary</FieldLabel>
                    <FieldDescription>
                      A morning overview of what’s due, shown in the app.
                    </FieldDescription>
                  </FieldContent>
                  <Switch id="daily" checked={field.value} onCheckedChange={field.onChange} />
                </Field>
              )}
            />
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>AI model</CardTitle>
          <CardDescription>
            Acadely runs models locally by default, so course content stays on your machine.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="provider">Provider</FieldLabel>
              <Select value="ollama" disabled>
                <SelectTrigger id="provider" className="w-full sm:w-80">
                  <SelectValue>Ollama (local)</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ollama">Ollama (local)</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>
                Other providers can be added later; each would be clearly marked as sending data off
                your machine.
              </FieldDescription>
            </Field>
            <Field data-invalid={!!formState.errors.ai?.model}>
              <FieldLabel htmlFor="model">Model</FieldLabel>
              <Input
                id="model"
                className="sm:w-80"
                defaultValue={initial.ai.model}
                aria-invalid={!!formState.errors.ai?.model}
                {...register("ai.model")}
              />
              <FieldDescription>
                The Ollama model tag. The model is chosen by evaluation results in Phase 5.
              </FieldDescription>
              <FieldError errors={[formState.errors.ai?.model]} />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!formState.isDirty || formState.isSubmitting}>
          Save changes
        </Button>
        {formState.isDirty ? (
          <Button type="button" variant="ghost" onClick={() => form.reset(initial)}>
            Discard
          </Button>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Google account</CardTitle>
          <CardDescription>
            Acadely asks for read-only access to Classroom. Gmail is optional and separate.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Link2 className="size-4" aria-hidden />{" "}
              {demo ? "No account connected (demo)" : "Not connected"}
            </p>
            <p className="text-muted-foreground text-xs">
              Permission details are shown before you connect.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/signin">Connect Google</Link>
          </Button>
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
                {demo
                  ? "Downloads the demo dataset as JSON."
                  : "Everything Acadely stores about you, as JSON (no access tokens)."}
              </p>
            </div>
            <Button type="button" variant="outline" onClick={downloadExport}>
              <Download /> Export
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Delete account</p>
              <p className="text-muted-foreground text-xs">
                {demo
                  ? "There is no account in demo mode. Once connected, this revokes Google access and deletes all your data."
                  : "Revokes Google access and permanently deletes all your data."}
              </p>
            </div>
            <Button type="button" variant="destructive" disabled={demo}>
              <Lock /> Delete account
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
