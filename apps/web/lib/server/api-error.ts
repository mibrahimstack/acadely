import "server-only";
import {
  errorStatus,
  zodIssuesToDetails,
  type ApiErrorBody,
  type ErrorCode,
} from "@acadely/validation";
import type { ZodError } from "zod";

/** Builds the consistent error response from docs/api-reference.md. */
export function apiError(
  code: ErrorCode,
  message: string,
  details?: ApiErrorBody["error"]["details"],
): Response {
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      requestId: `req_${crypto.randomUUID()}`,
      ...(details ? { details } : {}),
    },
  };
  return Response.json(body, { status: errorStatus[code] });
}

export function validationError(error: ZodError): Response {
  return apiError("VALIDATION_ERROR", "Request validation failed.", zodIssuesToDetails(error));
}
