import { describe, expect, it } from "vitest";
import { redactForLog } from "@/lib/log";

describe("structured log redaction", () => {
  it("redacts sensitive keys at any depth", () => {
    const out = redactForLog({ apiKey: "sk-live-123", nested: { password: "hunter2", Authorization: "Bearer x" }, ok: 1 }) as any;
    expect(out.apiKey).toBe("[REDACTED]");
    expect(out.nested.password).toBe("[REDACTED]");
    expect(out.nested.Authorization).toBe("[REDACTED]");
    expect(out.ok).toBe(1);
  });

  it("serialises errors without stacks or secrets", () => {
    const err: any = new Error("boom");
    err.code = "E_BOOM";
    const out = redactForLog({ error: err }) as any;
    expect(out.error.errorName).toBe("Error");
    expect(out.error.errorMessage).toBe("boom");
    expect(out.error.errorCode).toBe("E_BOOM");
    expect(JSON.stringify(out)).not.toContain("at ");
  });

  it("truncates long strings and caps arrays", () => {
    const out = redactForLog({ s: "x".repeat(5000), arr: Array.from({ length: 500 }, (_, i) => i) }) as any;
    expect(out.s.length).toBeLessThan(600);
    expect(out.arr.length).toBe(50);
  });
});
