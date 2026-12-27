/** Server-safe formatting helpers (no "use client" — callable from RSC). */
export function statusTone(status: string): "neutral" | "ok" | "warn" | "bad" | "accent" {
  const s = status.toUpperCase();
  if (["COMPLETED", "SCORED", "PASS", "CONNECTED"].includes(s)) return "ok";
  if (["RUNNING", "QUEUED", "PREPARING", "EVALUATING", "PENDING"].includes(s)) return "accent";
  if (["FAILED", "FAIL", "ERROR", "INFRA_ERROR", "CANCELLED"].includes(s)) return "bad";
  if (["TIMEOUT"].includes(s)) return "warn";
  return "neutral";
}

export function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "n/a";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "n/a";
  return new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
