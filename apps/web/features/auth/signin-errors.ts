import { errorGuidance, type GoogleErrorCategory } from "@acadely/google/errors";

/** Student-facing text for every ?error= value the auth routes can produce. */
const extra = {
  state_invalid: {
    title: "That sign-in link expired or was already used",
    action:
      "Start again from this page. Sign-in links work once, in the same browser, for 10 minutes.",
  },
  email_unverified: {
    title: "Your Google email isn’t verified",
    action: "Verify your email address with Google, then try again.",
  },
  account_mismatch: {
    title: "That was a different Google account",
    action: "Reconnect using the same Google account you signed up with.",
  },
  account_conflict: {
    title: "This email is linked to another Google account",
    action:
      "An Acadely account already exists for this email under a different Google account (for example, one that was deleted and re-created). For your security it isn’t linked automatically.",
  },
  not_configured: {
    title: "Google sign-in isn’t set up on this server",
    action: "The server needs a Google OAuth client. See docs/google-integration.md §4.",
  },
  too_many_requests: { title: "Too many sign-in attempts", action: "Wait a minute and try again." },
} as const;

export type SignInErrorCode = GoogleErrorCategory | keyof typeof extra;

export function signInErrorMessage(code: string | null): { title: string; action: string } | null {
  if (!code) return null;
  if (code in extra) return extra[code as keyof typeof extra];
  if (code in errorGuidance) return errorGuidance[code as GoogleErrorCategory];
  return { title: "Sign-in didn’t complete", action: "Please try again." };
}
