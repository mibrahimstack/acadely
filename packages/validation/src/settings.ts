import { z } from "zod";

export const reminderLeadHours = [1, 6, 24, 48, 72] as const;

function isIanaZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Student-editable settings (docs/api-reference.md, PATCH /api/settings).
 * Used by the settings form and, from Phase 3, by the API route.
 */
export const settingsSchema = z.object({
  displayName: z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters"),
  timezone: z.string().refine(isIanaZone, "Choose a valid time zone"),
  notifications: z.object({
    browser: z.boolean(),
    email: z.boolean(),
    reminderLeadHours: z
      .number()
      .refine(
        (v) => (reminderLeadHours as readonly number[]).includes(v),
        "Choose a reminder time",
      ),
    dailySummary: z.boolean(),
  }),
  ai: z.object({
    provider: z.enum(["ollama"]),
    model: z.string().trim().min(1, "Enter a model name").max(100),
  }),
});

export type Settings = z.infer<typeof settingsSchema>;
