"use client";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch, btnPrimary, Card, ErrorBox, inputCls, labelCls, Spinner } from "@/components/ui";
import { Github } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await apiFetch("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      router.push("/dashboard");
      router.refresh();
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <h1 className="mb-6 text-center text-2xl font-bold">Log in to AgentZero</h1>
      <Card className="p-6">
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className={labelCls} htmlFor="email">Email</label>
            <input id="email" type="email" required autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <div>
            <label className={labelCls} htmlFor="password">Password</label>
            <input id="password" type="password" required autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
          </div>
          <button disabled={busy} className={`${btnPrimary} w-full`}>{busy ? <Spinner label="Logging in…" /> : "Log in"}</button>
        </form>
        <div className="my-4 text-center text-xs text-muted">— or —</div>
        <a href="/api/auth/github" className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-panel2 px-4 py-2 text-sm font-medium hover:border-accent/60">
          <Github size={16} /> Continue with GitHub
        </a>
        <p className="mt-3 text-center text-[11px] text-muted">GitHub OAuth works when the server has GITHUB_CLIENT_ID/SECRET configured; otherwise use email login.</p>
        <p className="mt-4 text-center text-sm text-muted">
          No account? <Link href="/register" className="text-accent hover:underline">Register</Link>
        </p>
      </Card>
    </div>
  );
}
