import dns from "node:dns/promises";
import net from "node:net";

/**
 * SSRF guard for outbound fetches to user-configured URLs (custom agent
 * endpoints, OpenAI-compatible base URLs).
 *
 * Policy:
 * - Only http:/https: URLs.
 * - Cloud metadata endpoints (169.254.169.254, 100.100.100.100,
 *   metadata.google.internal) are ALWAYS blocked.
 * - Private/reserved/loopback/link-local resolved addresses are blocked
 *   unless the operator explicitly sets ALLOW_PRIVATE_AGENT_ENDPOINTS=true
 *   (intended for local LLM servers like Ollama on a trusted host).
 * - Redirects are re-validated hop-by-hop by the caller (see agents.ts).
 *
 * Residual risk (documented): DNS rebinding TOCTOU between resolution here
 * and connect-time resolution inside fetch cannot be fully eliminated
 * without IP-pinned connections. The metadata-IP always-block plus
 * redirect re-validation covers the practical attacks; treat custom agent
 * endpoints as operator-trusted configuration.
 */

const METADATA_IPS = new Set(["169.254.169.254", "100.100.100.100"]);
const METADATA_HOSTS = new Set(["metadata.google.internal", "metadata"]);

export function allowPrivateEndpoints(): boolean {
  return process.env.ALLOW_PRIVATE_AGENT_ENDPOINTS === "true";
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

export function isMetadataIp(ip: string): boolean {
  return METADATA_IPS.has(ip.toLowerCase());
}

/** True for loopback/private/link-local/reserved addresses. */
export function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (isMetadataIp(lower)) return true;
  const v4 = ipv4ToInt(lower);
  if (v4 !== null) {
    const b1 = Math.floor(v4 / 2 ** 24);
    const b2 = Math.floor((v4 % 2 ** 24) / 2 ** 16);
    if (b1 === 10) return true; // 10.0.0.0/8
    if (b1 === 127) return true; // loopback
    if (b1 === 172 && b2 >= 16 && b2 <= 31) return true; // 172.16.0.0/12
    if (b1 === 192 && b2 === 168) return true; // 192.168.0.0/16
    if (b1 === 169 && b2 === 254) return true; // link-local incl. metadata
    if (b1 === 100 && b2 >= 64 && b2 <= 127) return true; // CGNAT 100.64.0.0/10
    if (b1 === 0) return true; // 0.0.0.0/8 "this host"
    if (b1 >= 224) return true; // multicast/reserved
    return false;
  }
  // IPv6 (or v4-mapped)
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  if (lower === "::1" || lower === "::") return true;
  if (/^fe[89ab]/.test(lower)) return true; // fe80::/10 link-local (fe8,fe9,fea,feb)
  if (/^f[cd]/.test(lower)) return true; // fc00::/7 unique local
  if (/^ff/.test(lower)) return true; // multicast
  return false;
}

export function isPrivateHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || METADATA_HOSTS.has(h);
}

/**
 * Validate an outbound URL. Throws an Error with a user-facing message when
 * the URL is disallowed. When `tolerantDns` is true (creation-time checks),
 * DNS resolution failures are ignored instead of throwing — runtime checks
 * remain strict.
 */
export async function assertSafeOutboundUrl(rawUrl: string, opts: { tolerantDns?: boolean } = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Blocked outbound URL: unsupported protocol ${url.protocol}`);
  }
  const host = url.hostname.toLowerCase();
  if (METADATA_HOSTS.has(host)) {
    throw new Error("Blocked outbound URL: cloud metadata endpoint");
  }
  const literalIp = net.isIP(host) ? host : null;
  if (literalIp) {
    if (isMetadataIp(literalIp)) throw new Error("Blocked outbound URL: cloud metadata endpoint");
    if (isPrivateIp(literalIp) && !allowPrivateEndpoints()) {
      throw new Error("Blocked outbound URL: private/loopback addresses are not allowed for agent endpoints (set ALLOW_PRIVATE_AGENT_ENDPOINTS=true on the server to permit local endpoints)");
    }
    return url;
  }
  if (isPrivateHostname(host) && !allowPrivateEndpoints()) {
    throw new Error("Blocked outbound URL: localhost endpoints are not allowed for agent endpoints (set ALLOW_PRIVATE_AGENT_ENDPOINTS=true on the server to permit local endpoints)");
  }
  // Resolve and inspect every A/AAAA answer.
  let records: { address: string }[] = [];
  try {
    records = await dns.lookup(host, { all: true });
  } catch (err: any) {
    if (opts.tolerantDns) return url;
    throw new Error(`Blocked outbound URL: could not resolve host (${err?.code || "DNS error"})`);
  }
  for (const r of records) {
    if (isMetadataIp(r.address)) throw new Error("Blocked outbound URL: host resolves to a cloud metadata address");
    if (isPrivateIp(r.address) && !allowPrivateEndpoints()) {
      throw new Error("Blocked outbound URL: host resolves to a private/loopback address (set ALLOW_PRIVATE_AGENT_ENDPOINTS=true on the server to permit local endpoints)");
    }
  }
  return url;
}

/** Creation-time validation: returns an error message or null. */
export async function outboundUrlError(rawUrl: string | null | undefined): Promise<string | null> {
  if (!rawUrl) return null;
  try {
    await assertSafeOutboundUrl(rawUrl, { tolerantDns: true });
    return null;
  } catch (e: any) {
    return e?.message || "Invalid outbound URL";
  }
}
