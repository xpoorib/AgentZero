import { describe, expect, it } from "vitest";
import { buildDockerArgs, sandboxImage } from "@/lib/runner";

/**
 * Static verification of the Docker sandbox configuration (Gate 1).
 * NOTE: a real daemon is unavailable in this sandbox, so container EXECUTION
 * is unverified here — these tests verify the exact argv the runner will use
 * when a daemon is present. They do not prove container-escape resistance.
 */
describe("docker sandbox argv (static verification)", () => {
  const args = buildDockerArgs(["node", "--test", "x.mjs"], "/tmp/ws", { cpu: 1, memoryMb: 512 });

  it("disables networking entirely", () => {
    expect(args).toContain("--network");
    expect(args[args.indexOf("--network") + 1]).toBe("none");
  });
  it("drops all capabilities and disables privilege escalation", () => {
    expect(args).toContain("--cap-drop=ALL");
    expect(args).toContain("--security-opt=no-new-privileges:true");
  });
  it("uses a read-only rootfs with a bounded tmpfs", () => {
    expect(args).toContain("--read-only");
    expect(args.some((a) => a.startsWith("/tmp:rw,noexec,nosuid"))).toBe(true);
  });
  it("enforces CPU, memory and pid limits", () => {
    expect(args[args.indexOf("--cpus") + 1]).toBe("1");
    expect(args[args.indexOf("--memory") + 1]).toBe("512m");
    expect(args[args.indexOf("--pids-limit") + 1]).toBe("128");
  });
  it("mounts only the workspace and auto-removes the container", () => {
    expect(args).toContain("--rm");
    expect(args).toContain("/tmp/ws:/workspace:rw");
    expect(args.filter((a) => a.includes(":/workspace"))).toHaveLength(1);
    expect(args).not.toContain("/var/run/docker.sock");
    expect(args.join(" ")).not.toContain("docker.sock");
  });
  it("uses the operator-configured image and IGNORES benchmark-supplied images", () => {
    const withEvil = buildDockerArgs(["true"], "/tmp/ws", { image: "evil.example/pwn:latest" });
    expect(withEvil).toContain(sandboxImage());
    expect(withEvil.join(" ")).not.toContain("evil.example");
    expect(withEvil.join(" ")).not.toContain("pwn:latest");
  });
  it("clamps hostile resource values from benchmark records", () => {
    const clamped = buildDockerArgs(["true"], "/tmp/ws", { cpu: 1000, memoryMb: 1_000_000 });
    expect(clamped[clamped.indexOf("--cpus") + 1]).toBe("4");
    expect(clamped[clamped.indexOf("--memory") + 1]).toBe("4096m");
    const floor = buildDockerArgs(["true"], "/tmp/ws", { cpu: 0, memoryMb: 1 });
    expect(Number(floor[floor.indexOf("--cpus") + 1])).toBeGreaterThan(0);
    expect(floor[floor.indexOf("--memory") + 1]).toBe("64m");
  });
  it("places the command after the image", () => {
    expect(args.slice(-3)).toEqual(["node", "--test", "x.mjs"]);
  });
});
