import crypto from "node:crypto";

/** Password hashing with scrypt (built into Node — no native deps). */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored?.startsWith("scrypt:")) return false;
  const [, salt, hash] = stored.split(":");
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function encryptionKey(): Buffer {
  const raw = process.env.AGENTZERO_ENCRYPTION_KEY;
  if (raw) {
    // Accept 64-char hex or any base64/utf8 secret; normalize to 32 bytes.
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
    try {
      const b64 = Buffer.from(raw, "base64");
      if (b64.length === 32) return b64;
    } catch {
      /* fall through */
    }
    return crypto.createHash("sha256").update(raw).digest();
  }
  const secret = process.env.AUTH_SECRET || "dev-only-insecure-secret-change-me";
  if (process.env.NODE_ENV === "production" && !raw) {
    console.warn("[agentzero] AGENTZERO_ENCRYPTION_KEY not set in production — deriving from AUTH_SECRET. Set an explicit key.");
  }
  return crypto.createHash("sha256").update(`agentzero-enc:${secret}`).digest();
}

/** AES-256-GCM encryption for provider/GitHub credentials at rest. */
export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptSecret(payload: string): string {
  const [v, ivHex, tagHex, dataHex] = payload.split(":");
  if (v !== "v1") throw new Error("Unsupported ciphertext format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function randomApiKey(): { full: string; prefix: string; hash: string } {
  const token = crypto.randomBytes(24).toString("base64url");
  const full = `az_live_${token}`;
  return { full, prefix: full.slice(0, 12), hash: sha256(full) };
}

// ---------------------------------------------------------------------------
// Session tokens: `<base64url(payload)>.<base64url(hmac)>`, 7-day expiry.
// Stateless, httpOnly-cookie friendly, revocable-ish via token version claim
// (bumps on password change are handled by storing `tv` on the user row in a
// future migration; for now expiry + role checks happen server-side per request).
// ---------------------------------------------------------------------------

export interface SessionPayload {
  sub: string;
  email: string;
  role: string;
  exp: number;
}

function signingSecret(): string {
  const s = process.env.AUTH_SECRET || "dev-only-insecure-secret-change-me";
  if (process.env.NODE_ENV === "production" && !process.env.AUTH_SECRET) {
    console.warn("[agentzero] AUTH_SECRET is not set in production!");
  }
  return s;
}

export function signSession(payload: Omit<SessionPayload, "exp"> & { exp?: number }): string {
  const body: SessionPayload = { ...payload, exp: payload.exp ?? Math.floor(Date.now() / 1000) + 7 * 24 * 3600 };
  const encoded = Buffer.from(JSON.stringify(body)).toString("base64url");
  const sig = crypto.createHmac("sha256", signingSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySession(token: string): SessionPayload | null {
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac("sha256", signingSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
