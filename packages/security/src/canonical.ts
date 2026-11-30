import { sha256 } from "./tokens";

/**
 * Deterministic JSON: object keys sorted at every level, `undefined` members dropped.
 * Two payloads with the same content always produce the same string (and hash),
 * whatever order the source API returned their keys in.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}

/** SHA-256 of the canonical JSON: a stable fingerprint of a source's content. */
export function contentHash(value: unknown): string {
  return sha256(canonicalJson(value));
}
