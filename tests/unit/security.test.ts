import { describe, expect, it } from "vitest";
import { assertSafeOutboundUrl, isMetadataIp, isPrivateIp, isPrivateHostname } from "@/lib/urlguard";
import { isOwnerOrAdmin, redactParticipant, redactTestResults } from "@/lib/redact";

describe("SSRF guard (urlguard)", () => {
  it("classifies private/reserved IPv4 ranges", () => {
    for (const ip of ["10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1"]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "1.1.1.1", "93.184.216.34"]) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });
  it("classifies IPv6 loopback/ULA/link-local and v4-mapped", () => {
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("fe80::1")).toBe(true);
    expect(isPrivateIp("fd00::1")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });
  it("always blocks cloud metadata targets", () => {
    expect(isMetadataIp("169.254.169.254")).toBe(true);
    expect(isPrivateHostname("metadata.google.internal")).toBe(true);
    expect(isPrivateHostname("localhost")).toBe(true);
  });
  it("rejects literal private/metadata URLs before any fetch", async () => {
    await expect(assertSafeOutboundUrl("http://127.0.0.1:8899/hook")).rejects.toThrow(/private\/loopback/);
    await expect(assertSafeOutboundUrl("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/metadata/);
    await expect(assertSafeOutboundUrl("http://[::1]/admin")).rejects.toThrow();
    await expect(assertSafeOutboundUrl("file:///etc/passwd")).rejects.toThrow(/unsupported protocol/);
    await expect(assertSafeOutboundUrl("http://metadata.google.internal/")).rejects.toThrow(/metadata/);
    await expect(assertSafeOutboundUrl("http://localhost:11434/api")).rejects.toThrow(/localhost/);
  });
  it("hostname checks are case-insensitive", async () => {
    await expect(assertSafeOutboundUrl("http://LOCALHOST:3000/x")).rejects.toThrow();
  });
});

describe("public-view redaction", () => {
  it("strips hidden test output but keeps names/statuses", () => {
    const out = redactTestResults([
      { name: "h", kind: "HIDDEN", status: "FAIL", output: "expected 42 got 7" },
      { name: "v", kind: "VISIBLE", status: "PASS", output: "ok" },
    ]);
    expect(out[0].output).toBeNull();
    expect(out[0].name).toBe("h");
    expect(out[1].output).toBe("ok");
  });
  it("strips patchText for public viewers", () => {
    const p = redactParticipant({ patchText: "diff --git secret", testResults: [] });
    expect(p.patchText).toBeNull();
  });
  it("owner/admin detection", () => {
    expect(isOwnerOrAdmin({ id: "a", role: "USER" }, "a")).toBe(true);
    expect(isOwnerOrAdmin({ id: "a", role: "USER" }, "b")).toBe(false);
    expect(isOwnerOrAdmin({ id: "root", role: "ADMIN" }, "b")).toBe(true);
    expect(isOwnerOrAdmin(null, "a")).toBe(false);
  });
});

describe("connection-time DNS guard (Gate 2, rebinding defence)", () => {
  const lookupAsync = (lookup: any, host: string, options: any = {}) =>
    new Promise<any>((resolve, reject) => {
      lookup(host, options, (err: any, address: any, family: any) => (err ? reject(err) : resolve({ address, family })));
    });

  it("blocks a public hostname that rebinds to loopback at connect time", async () => {
    const { makeGuardedLookup } = await import("@/lib/urlguard");
    const lookup = makeGuardedLookup(async () => [{ address: "127.0.0.1", family: 4 }]);
    await expect(lookupAsync(lookup, "innocent.example.com")).rejects.toThrow(/private\/loopback/);
  });
  it("blocks when ANY answer is private (mixed records)", async () => {
    const { makeGuardedLookup } = await import("@/lib/urlguard");
    const lookup = makeGuardedLookup(async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.9", family: 4 },
    ]);
    await expect(lookupAsync(lookup, "mixed.example.com")).rejects.toThrow(/private\/loopback/);
  });
  it("blocks IPv4-mapped IPv6 private answers", async () => {
    const { makeGuardedLookup } = await import("@/lib/urlguard");
    const lookup = makeGuardedLookup(async () => [{ address: "::ffff:192.168.0.1", family: 6 }]);
    await expect(lookupAsync(lookup, "mapped.example.com")).rejects.toThrow();
  });
  it("blocks metadata addresses at connect time even for public names", async () => {
    const { makeGuardedLookup } = await import("@/lib/urlguard");
    const lookup = makeGuardedLookup(async () => [{ address: "169.254.169.254", family: 4 }]);
    await expect(lookupAsync(lookup, "sneaky.example.com")).rejects.toThrow(/metadata/);
  });
  it("allows genuinely public answers", async () => {
    const { makeGuardedLookup } = await import("@/lib/urlguard");
    const lookup = makeGuardedLookup(async () => [{ address: "93.184.216.34", family: 4 }]);
    const res = await lookupAsync(lookup, "example.com");
    expect(res.address).toBe("93.184.216.34");
  });
  it("honours the operator opt-in for private endpoints, but metadata stays blocked pre-flight", async () => {
    const prev = process.env.ALLOW_PRIVATE_AGENT_ENDPOINTS;
    process.env.ALLOW_PRIVATE_AGENT_ENDPOINTS = "true";
    try {
      const { makeGuardedLookup } = await import("@/lib/urlguard");
      const lookup = makeGuardedLookup(async () => [{ address: "127.0.0.1", family: 4 }]);
      const res = await lookupAsync(lookup, "ollama.local");
      expect(res.address).toBe("127.0.0.1");
      // Metadata literal still blocked by pre-flight validation:
      await expect(assertSafeOutboundUrl("http://169.254.169.254/")).rejects.toThrow(/metadata/);
    } finally {
      if (prev === undefined) delete process.env.ALLOW_PRIVATE_AGENT_ENDPOINTS;
      else process.env.ALLOW_PRIVATE_AGENT_ENDPOINTS = prev;
    }
  });
});
