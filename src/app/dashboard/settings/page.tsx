"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { apiFetch, Badge, btnDanger, btnPrimary, Card, ErrorBox, inputCls, labelCls, Spinner } from "@/components/ui";
import { KeyRound, ShieldCheck } from "lucide-react";

export default function SettingsPage() {
  const [me, setMe] = useState<any>(null);
  const [keys, setKeys] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [keyName, setKeyName] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, k] = await Promise.all([apiFetch("/api/v1/auth/me"), apiFetch("/api/v1/api-keys")]);
      setMe(m.user); setKeys(k.apiKeys);
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function createKey(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null); setSecret(null);
    try {
      const d = await apiFetch("/api/v1/api-keys", { method: "POST", body: JSON.stringify({ name: keyName }) });
      setSecret(d.secret); setKeyName(""); await load();
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function revoke(id: string) {
    if (!confirm("Revoke this API key? Clients using it will be rejected immediately.")) return;
    await apiFetch(`/api/v1/api-keys/${id}`, { method: "DELETE" }).catch(() => undefined);
    await load();
  }

  if (!me) return <Spinner label="Loading settings…" />;

  return (
    <div className="max-w-3xl">
      <h1 className="mb-6 text-xl font-bold">Settings</h1>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}

      <Card className="mb-6 p-5">
        <h2 className="mb-3 font-semibold">Profile</h2>
        <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
          <dt className="text-muted">Email</dt><dd>{me.email}</dd>
          <dt className="text-muted">Name</dt><dd>{me.name || "—"}</dd>
          <dt className="text-muted">Role</dt><dd><Badge tone={me.role === "ADMIN" ? "accent" : "neutral"}>{me.role}</Badge></dd>
          <dt className="text-muted">GitHub</dt><dd>{me.githubLogin || "not connected"}</dd>
          <dt className="text-muted">Auth</dt><dd>Email/password{me.githubLogin ? " + GitHub OAuth" : ""}</dd>
        </dl>
        <p className="mt-3 text-xs text-muted">Profile editing (avatar/bio/timezone) is stored on your UserProfile via the API; email changes require re-verification and are intentionally not self-serve in v1.</p>
      </Card>

      <Card className="mb-6 p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold"><ShieldCheck size={16} className="text-accent" /> Security</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Passwords hashed with scrypt; sessions are HMAC-signed httpOnly cookies.</li>
          <li>Provider/GitHub credentials encrypted AES-256-GCM at rest, never exposed to browsers or sandboxes.</li>
          <li>Security-relevant actions (login, agent creation, credential rotation, API key changes) are written to the audit log.</li>
          <li>Found a vulnerability? See SECURITY.md in the repository — please do not open a public issue first.</li>
        </ul>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 flex items-center gap-2 font-semibold"><KeyRound size={16} className="text-accent" /> API keys</h2>
        <p className="mb-3 text-sm text-muted">Use keys for scripting: <code className="rounded bg-panel2 px-1">Authorization: Bearer az_live_…</code>. Only SHA-256 hashes are stored; the secret is shown once.</p>
        {secret && (
          <div className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3" role="alert">
            <p className="text-xs font-medium text-emerald-200">New API key — copy it now, it will not be shown again:</p>
            <code className="mt-1 block break-all font-mono text-sm text-emerald-100">{secret}</code>
          </div>
        )}
        <form onSubmit={createKey} className="mb-4 flex gap-2">
          <div className="flex-1">
            <label className={labelCls} htmlFor="kn">Key name</label>
            <input id="kn" required className={inputCls} value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="CI runner" />
          </div>
          <button disabled={busy} className={`${btnPrimary} self-end`}>{busy ? <Spinner label="Creating…" /> : "Create key"}</button>
        </form>
        {!keys && <Spinner label="Loading keys…" />}
        <ul className="divide-y divide-border/60">
          {keys?.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span>
                <span className="font-medium">{k.name}</span>{" "}
                <span className="font-mono text-xs text-muted">{k.prefix}…</span>{" "}
                {k.revokedAt ? <Badge tone="bad">REVOKED</Badge> : <Badge tone="ok">ACTIVE</Badge>}
                <span className="block text-xs text-muted">Created {new Date(k.createdAt).toLocaleDateString()}{k.lastUsedAt ? ` · last used ${new Date(k.lastUsedAt).toLocaleString()}` : " · never used"}</span>
              </span>
              {!k.revokedAt && <button onClick={() => revoke(k.id)} className={btnDanger}>Revoke</button>}
            </li>
          ))}
          {keys && keys.length === 0 && <li className="py-3 text-sm text-muted">No API keys yet.</li>}
        </ul>
      </Card>
    </div>
  );
}
