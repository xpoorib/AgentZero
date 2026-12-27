"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { apiFetch } from "./ui";
import { Bot, LayoutDashboard, LogOut, Menu, X } from "lucide-react";

const links = [
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/benchmarks", label: "Benchmarks" },
  { href: "/agents", label: "Agents" },
  { href: "/docs", label: "Docs" },
  { href: "/about", label: "About" },
];

export default function Nav() {
  const [user, setUser] = useState<any>(null);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    apiFetch("/api/v1/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, [pathname]);

  async function logout() {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-white">
            <Bot size={16} />
          </span>
          Agent<span className="text-accent">Zero</span>
        </Link>
        <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Primary">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-md px-3 py-1.5 text-sm text-muted transition hover:bg-panel2 hover:text-text">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {user ? (
            <>
              <Link href="/dashboard" className={btnSmall}>
                <LayoutDashboard size={15} /> Dashboard
              </Link>
              <span className="hidden text-sm text-muted lg:block">{user.email}</span>
              <button onClick={logout} className={btnSmall} aria-label="Log out">
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="hidden rounded-lg px-3 py-1.5 text-sm text-muted hover:text-text sm:block">
                Log in
              </Link>
              <Link href="/register" className="rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-500">
                Get started
              </Link>
            </>
          )}
          <button className="rounded-md p-1.5 text-muted md:hidden" onClick={() => setOpen(!open)} aria-label="Toggle menu">
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="border-t border-border px-4 py-2 md:hidden" aria-label="Mobile">
          {[...links, ...(user ? [{ href: "/dashboard", label: "Dashboard" }] : [{ href: "/login", label: "Log in" }, { href: "/register", label: "Register" }])].map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-sm text-muted hover:bg-panel2 hover:text-text">
              {l.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

const btnSmall = "inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel2 px-3 py-1.5 text-sm font-medium hover:border-accent/60";
