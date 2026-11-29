/** Status of one dependency as reported by a health endpoint. */
export type ServiceStatus = "ok" | "down";

export interface HealthReport {
  status: ServiceStatus;
  /** Per-dependency status. Never contains error details (those go to logs). */
  services: Record<string, ServiceStatus>;
  checkedAt: string;
}

/** Overall status is "ok" only when every dependency is "ok". */
export function summarizeHealth(services: Record<string, ServiceStatus>): HealthReport {
  const status: ServiceStatus = Object.values(services).every((s) => s === "ok") ? "ok" : "down";
  return { status, services, checkedAt: new Date().toISOString() };
}
