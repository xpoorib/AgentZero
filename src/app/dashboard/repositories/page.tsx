"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { apiFetch, Badge, btnPrimary, Card, EmptyState, ErrorBox, inputCls, labelCls, Spinner, statusTone } from "@/components/ui";
import { GitBranch, Github, Link2, Unlink } from "lucide-react";

export default function RepositoriesPage() {
  const [repos, setRepos] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const [githubRepos, setGithubRepos] = useState<any[] | null>(null);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [branches, setBranches] = useState<Record<string, any[]>>({});

  const load = useCallback(async () => {
    try { const d = await apiFetch("/api/v1/repositories?pageSize=100"); setRepos(d.repositories); setError(null); }
    catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await apiFetch("/api/v1/repositories/connect", { method: "POST", body: JSON.stringify({ url, selectedBranch: branch || undefined }) });
      setUrl(""); setBranch(""); await load();
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function loadGithub() {
    setGithubError(null); setGithubRepos(null);
    try { const d = await apiFetch("/api/v1/github/repos"); setGithubRepos(d.repositories); }
    catch (e: any) { setGithubError(e.message); }
  }

  async function loadBranches(repo: any) {
    if (expanded === repo.id) { setExpanded(null); return; }
    setExpanded(repo.id);
    if (branches[repo.id]) return;
    try {
      const d = await apiFetch(`/api/v1/github/branches?repo=${encodeURIComponent(repo.owner + "/" + repo.name)}`);
      setBranches((b) => ({ ...b, [repo.id]: d.branches }));
    } catch (e: any) { setBranches((b) => ({ ...b, [repo.id]: [{ name: `(${e.message})` }] })); }
  }

  async function disconnect(id: string) {
    if (!confirm("Disconnect this repository? Past competition results keep their provenance snapshot.")) return;
    await apiFetch(`/api/v1/repositories/${id}`, { method: "DELETE" }).catch(() => undefined);
    await load();
  }

  async function connectGithubRepo(r: any) {
    setBusy(true); setError(null);
    try { await apiFetch("/api/v1/repositories/connect", { method: "POST", body: JSON.stringify({ url: r.url, defaultBranch: r.defaultBranch }) }); await load(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <h1 className="mb-1 text-xl font-bold">Repositories</h1>
      <p className="mb-6 text-sm text-muted">Connect GitHub repositories by URL (metadata is verified against the GitHub API when reachable), or via GitHub OAuth to pick from your accounts. Tokens are encrypted server-side and never sent to the browser.</p>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Link2 size={16} className="text-accent" /> Add manually</h2>
          <form onSubmit={add} className="space-y-3">
            <div>
              <label className={labelCls} htmlFor="repo-url">Repository URL</label>
              <input id="repo-url" required className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/repo" />
            </div>
            <div>
              <label className={labelCls} htmlFor="repo-branch">Branch (optional)</label>
              <input id="repo-branch" className={inputCls} value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" />
            </div>
            <button disabled={busy} className={btnPrimary}>{busy ? <Spinner label="Connecting…" /> : "Connect repository"}</button>
          </form>

          <div className="mt-6 border-t border-border pt-4">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Github size={15} /> GitHub account</h3>
            <p className="mb-2 text-xs text-muted">Requires server-side GITHUB_CLIENT_ID/SECRET and a one-time OAuth sign-in from the login page. OAuth scope: repo + read:user (GitHub repo scope covers private-repo metadata; tokens stay encrypted server-side).</p>
            <a href="/api/auth/github" className="mb-2 inline-block rounded-lg border border-border bg-panel2 px-3 py-1.5 text-sm hover:border-accent/60">Connect with GitHub OAuth</a>
            <button onClick={loadGithub} className="ml-2 rounded-lg border border-border bg-panel2 px-3 py-1.5 text-sm hover:border-accent/60">List my GitHub repos</button>
            {githubError && <p className="mt-2 text-xs text-amber-300">{githubError}</p>}
            {githubRepos && (
              <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {githubRepos.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg bg-panel2 px-3 py-2 text-sm">
                    <span className="truncate">{r.fullName} <span className="text-xs text-muted">{r.language || ""}{r.private ? " · private" : ""}</span></span>
                    <button onClick={() => connectGithubRepo(r)} className="shrink-0 text-xs text-accent hover:underline">Connect</button>
                  </li>
                ))}
                {githubRepos.length === 0 && <li className="text-sm text-muted">No repositories returned by GitHub.</li>}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-3">
          {!repos && !error && <Spinner label="Loading repositories…" />}
          {repos && repos.length === 0 && <EmptyState title="No repositories connected" body="Add one by URL above. Bundled sample-benchmark competitions do not need a repository — they run from versioned local templates." />}
          {repos?.map((r) => {
            const conn = r.connections?.[0];
            return (
              <Card key={r.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <a href={r.url} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">{r.fullName}</a>
                    <p className="text-xs text-muted">{r.description || "No description"} · {r.language || "Unknown language"} · source {r.source}{r.isPrivate ? " · private" : ""}</p>
                  </div>
                  <Badge tone={statusTone(conn?.status || "CONNECTED")}>{conn?.status || "CONNECTED"}</Badge>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1"><GitBranch size={12} /> {conn?.selectedBranch || r.defaultBranch}</span>
                  <button onClick={() => loadBranches(r)} className="text-accent hover:underline">View branches</button>
                  <button onClick={() => disconnect(r.id)} className="inline-flex items-center gap-1 text-red-300 hover:underline"><Unlink size={12} /> Disconnect</button>
                </div>
                {expanded === r.id && (
                  <ul className="mt-2 space-y-1 rounded-lg bg-panel2 p-3 font-mono text-xs">
                    {(branches[r.id] || []).map((b: any) => <li key={b.name}>{b.name}{b.sha ? <span className="text-muted"> · {String(b.sha).slice(0, 8)}</span> : null}</li>)}
                    {!branches[r.id] && <li className="text-muted">Loading branches from GitHub…</li>}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
