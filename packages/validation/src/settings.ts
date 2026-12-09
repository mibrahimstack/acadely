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

/** Phase 9: which school email domains to read (lower-case, no "@"). */
const domainPattern = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const gmailSettingsSchema = z
  .object({
    enabled: z.boolean(),
    domains: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .transform((d) => d.replace(/^@/, ""))
          .refine((d) => domainPattern.test(d), "Enter a domain like school.edu"),
      )
      .max(5, "Up to 5 domains")
      .transform((ds) => [...new Set(ds)]),
  })
  .refine((s) => !s.enabled || s.domains.length > 0, {
    message: "Add your school's email domain",
    path: ["domains"],
  });
export type GmailSettingsInput = z.infer<typeof gmailSettingsSchema>;

export const resolveConflictSchema = z.object({ choice: z.enum(["classroom", "email"]) });
