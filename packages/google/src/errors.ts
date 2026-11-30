/**
 * Google errors mapped to a small set of categories the UI and worker act on.
 * Messages are safe to show and log: they never include tokens or response bodies.
 */
export type GoogleErrorCategory =
  | "invalid_grant" // refresh token expired/revoked → student must reconnect
  | "access_denied" // student cancelled or refused consent
  | "unauthenticated" // access token rejected (401)
  | "permission_denied" // 403: missing scope, or the school blocks third-party access
  | "not_found"
  | "rate_limited" // 429
  | "unavailable" // 5xx
  | "network" // no response / timeout
  | "invalid_request" // 400 and anything else unexpected
  | "misconfigured"; // our client id/secret/redirect URI is wrong

export class GoogleApiError extends Error {
  constructor(
    public readonly category: GoogleErrorCategory,
    message: string,
    public readonly status: number | null = null,
    /** Google's machine-readable reason (e.g. "SERVICE_DISABLED"), when present. Not user content. */
    public readonly reason: string | null = null,
  ) {
    super(message);
    this.name = "GoogleApiError";
  }

  /** Worth retrying automatically (later). Everything else needs a fix or the student. */
  get retryable(): boolean {
    return (
      this.category === "rate_limited" ||
      this.category === "unavailable" ||
      this.category === "network"
    );
  }
}

export function categorizeStatus(status: number): GoogleErrorCategory {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "permission_denied";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "invalid_request";
}

/** OAuth token-endpoint error codes (RFC 6749 §5.2) → categories. */
export function categorizeOAuthError(code: string | undefined): GoogleErrorCategory {
  switch (code) {
    case "invalid_grant":
      return "invalid_grant";
    case "access_denied":
      return "access_denied";
    case "invalid_client":
    case "unauthorized_client":
    case "redirect_uri_mismatch":
      return "misconfigured";
    default:
      return "invalid_request";
  }
}

/** Student-facing explanation and recovery step for each category. */
export const errorGuidance: Record<GoogleErrorCategory, { title: string; action: string }> = {
  invalid_grant: {
    title: "Your Google connection expired",
    action:
      "Reconnect your Google account. This happens if access was revoked or the connection was unused for a long time.",
  },
  access_denied: {
    title: "Google access wasn't granted",
    action: "You cancelled or declined on Google's consent screen. Try again when you're ready.",
  },
  unauthenticated: {
    title: "Google rejected the sign-in",
    action: "Try reconnecting your Google account.",
  },
  permission_denied: {
    title: "Google denied access to Classroom",
    action:
      "Either a permission wasn't granted, or your school restricts third-party apps. Reconnect and allow Classroom access, or ask your school's IT admin.",
  },
  not_found: {
    title: "Not found in Google Classroom",
    action: "It may have been removed or you may no longer have access.",
  },
  rate_limited: {
    title: "Google is limiting requests",
    action: "Acadely will retry automatically in a few minutes.",
  },
  unavailable: {
    title: "Google is temporarily unavailable",
    action: "Acadely will retry automatically.",
  },
  network: {
    title: "Couldn't reach Google",
    action: "Check the connection; Acadely will retry automatically.",
  },
  invalid_request: {
    title: "Google rejected the request",
    action: "This is likely a bug in Acadely. It has been logged.",
  },
  misconfigured: {
    title: "Google sign-in is misconfigured",
    action:
      "The server's Google OAuth settings are wrong (client ID, secret or redirect URI). See docs/google-integration.md.",
  },
};
