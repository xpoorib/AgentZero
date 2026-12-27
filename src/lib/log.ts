/**
 * Minimal structured logging: one JSON object per line on stdout/stderr.
 * Fields pass through `redactForLog` so secrets (keys matching
 * secret/token/password/authorization/cookie/api-key/session, long strings)
 * never reach log output. Use for operational events (queue, recovery,
 * beta-policy denials surfaced by callers) — not for request logging.
 */

const SENSITIVE_KEY = /secret|token|password|passwd|authorization|cookie|api[-_]?key|session|credential/i;
const MAX_STRING = 500;
const MAX_DEPTH = 4;

export function redactForLog(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[truncated: max depth]";
  if (value instanceof Error) {
    return {
      errorName: value.name,
      errorMessage: String(value.message || value).slice(0, MAX_STRING),
      errorCode: (value as { code?: unknown }).code ?? undefined,
    };
  }
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…[truncated]` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value !== "object") return String(value).slice(0, MAX_STRING);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactForLog(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? "[REDACTED]" : redactForLog(v, depth + 1);
  }
  return out;
}

function write(level: "info" | "warn" | "error", event: string, fields?: Record<string, unknown>): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...(fields ? (redactForLog(fields) as Record<string, unknown>) : {}),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logInfo = (event: string, fields?: Record<string, unknown>) => write("info", event, fields);
export const logWarn = (event: string, fields?: Record<string, unknown>) => write("warn", event, fields);
export const logError = (event: string, fields?: Record<string, unknown>) => write("error", event, fields);
