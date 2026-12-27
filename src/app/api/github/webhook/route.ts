import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { audit, json } from "@/lib/http";
export async function POST(req: Request) {
  const body = await req.text();
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (secret) {
    const sig = req.headers.get("x-hub-signature-256") || "";
    const expected = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json({ error: { code: "BAD_SIGNATURE", message: "Invalid webhook signature" } }, 401);
  }
  let payload: any = {};
  try { payload = JSON.parse(body); } catch {}
  const event = req.headers.get("x-github-event") || "unknown";
  await audit(null, `github.webhook.${event}`, "GitHub", payload?.repository?.full_name, { action: payload?.action });
  if (event === "ping") return json({ ok: true, pong: true });
  return json({ ok: true, received: event });
}
