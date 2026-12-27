import { describe, expect, it } from "vitest";
import { agentSchema, benchmarkSchema, parseBody } from "@/lib/validation";
import { assertCanAccessOwned, ApiError, type AuthUser } from "@/lib/auth";

const user = (id: string, role = "USER"): AuthUser => ({ id, email: `${id}@x.io`, name: null, role, githubLogin: null });

describe("input validation", () => {
  it("rejects invalid benchmark slugs and categories", () => {
    expect(() => parseBody(benchmarkSchema, { name: "x", slug: "Bad Slug!", description: "d", category: "BUG_FIX", taskInstructions: "t", repoPath: "calculator" })).toThrow(/Validation failed/);
    expect(() => parseBody(benchmarkSchema, { name: "x", slug: "ok-slug", description: "d", category: "NOPE", taskInstructions: "t", repoPath: "calculator" })).toThrow();
  });
  it("accepts a minimal valid benchmark with defaults", () => {
    const b = parseBody(benchmarkSchema, { name: "Fix it", slug: "fix-it", description: "d", category: "BUG_FIX", taskInstructions: "t", repoPath: "calculator" });
    expect(b.difficulty).toBe("MEDIUM");
    expect(b.timeLimitSec).toBe(300);
  });
  it("rejects unknown agent kinds", () => {
    expect(() => parseBody(agentSchema, { name: "a", kind: "SKYNET" })).toThrow();
    expect(parseBody(agentSchema, { name: "a", kind: "CLI", command: "true" }).kind).toBe("CLI");
  });
});

describe("ownership / RBAC", () => {
  it("owner and admin pass; strangers get 403", () => {
    assertCanAccessOwned(user("u1"), "u1");
    assertCanAccessOwned(user("root", "ADMIN"), "u1");
    expect(() => assertCanAccessOwned(user("u2"), "u1")).toThrow(ApiError);
    expect(() => assertCanAccessOwned(user("u2"), null)).toThrow(/do not have access/);
  });
});
