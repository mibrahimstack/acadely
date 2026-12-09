"use client";

/** Error from an Acadely API route, carrying the documented code and message. */
export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function csrfToken(): string {
  return (
    document.cookie
      .split("; ")
      .find((c) => c.startsWith("acadely_csrf="))
      ?.split("=")[1] ?? ""
  );
}

/**
 * fetch wrapper for /api routes: JSON in/out, CSRF header on writes, typed errors.
 * `keepalive` lets a small write finish even if the student leaves or reloads the page
 * right after it (the browser would otherwise cancel it).
 */
export async function apiFetch<T>(
  path: string,
  init: { method?: string; body?: unknown; keepalive?: boolean } = {},
): Promise<T> {
  const method = init.method ?? "GET";
  const res = await fetch(path, {
    method,
    headers: {
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "x-acadely-csrf": csrfToken() } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    credentials: "same-origin",
    ...(init.keepalive ? { keepalive: true } : {}),
  });
  return readResponse<T>(res);
}

/** Multipart upload (the browser sets the boundary), with the CSRF header. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { Accept: "application/json", "x-acadely-csrf": csrfToken() },
    body: form,
    credentials: "same-origin",
  });
  return readResponse<T>(res);
}

async function readResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiRequestError(
      res.status,
      err?.code ?? "INTERNAL_ERROR",
      err?.message ?? "Something went wrong.",
    );
  }
  return data as T;
}
