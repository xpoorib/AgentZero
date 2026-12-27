"use client";
import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch, Spinner } from "@/components/ui";
import { Bot, FlaskConical, GitBranch, LayoutDashboard, Plus, Settings, Swords } from "lucide-react";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: <LayoutDashboard size={16} /> },
  { href: "/dashboard/repositories", label: "Repositories", icon: <GitBranch size={16} /> },
  { href: "/dashboard/agents", label: "Agents", icon: <Bot size={16} /> },
  { href: "/dashboard/competitions", label: "Competitions", icon: <Swords size={16} /> },
  { href: "/dashboard/competitions/new", label: "New competition", icon: <Plus size={16} /> },
  { href: "/dashboard/settings", label: "Settings & API keys", icon: <Settings size={16} /> },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<any>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let alive = true;
    apiFetch("/api/v1/auth/me")
      .then((d) => { if (!alive) return; setUser(d.user); setChecked(true); if (!d.user) router.push("/login"); })
      .catch(() => { if (alive) { setChecked(true); router.push("/login"); } });
    return () => { alive = false; };
  }, [router]);

  if (!checked) return <div className="mx-auto max-w-3xl px-4 py-16"><Spinner label="Checking your session…" /></div>;
  if (!user) return null;

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_1fr]">
      <aside>
        <nav className="space-y-1" aria-label="Dashboard">
          {NAV.map((n) => {
            const active = n.href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${active ? "bg-accent/15 font-semibold text-blue-200" : "text-muted hover:bg-panel2 hover:text-text"}`}>
                {n.icon} {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-6 rounded-xl border border-border bg-panel p-4 text-xs text-muted">
          <FlaskConical size={15} className="mb-1.5 text-accent" />
          Signed in as <span className="text-text">{user.email}</span>
          {user.githubLogin && <span className="block">GitHub: {user.githubLogin}</span>}
          <span className="mt-1 block">Role: {user.role}</span>
        </div>
      </aside>
      <section className="min-w-0">{children}</section>
    </div>
  );
}
