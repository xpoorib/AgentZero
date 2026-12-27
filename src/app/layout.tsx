import type { Metadata } from "next";
import "./globals.css";
import Nav from "@/components/Nav";
import Link from "next/link";
import { Github } from "lucide-react";

export const metadata: Metadata = {
  title: "AgentZero — Prove What AI Can Actually Build",
  description:
    "AgentZero is an open-source platform for benchmarking AI coding agents on real software engineering tasks. One bug. Multiple AI agents. One objective winner — decided by tests, not self-reported success.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-bg text-text antialiased">
        <Nav />
        <main>{children}</main>
        <footer className="mt-16 border-t border-border">
          <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-muted sm:px-6 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="font-semibold text-text">AgentZero</p>
              <p className="mt-1 max-w-md">Open-source benchmarking for AI coding agents. Results come from executed tests in isolated workspaces — never from an agent grading itself.</p>
            </div>
            <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Footer">
              <Link href="/leaderboard" className="hover:text-text">Leaderboard</Link>
              <Link href="/benchmarks" className="hover:text-text">Benchmarks</Link>
              <Link href="/agents" className="hover:text-text">Agents</Link>
              <Link href="/docs" className="hover:text-text">Documentation</Link>
              <Link href="/about" className="hover:text-text">About</Link>
              <a href="https://github.com/xpoorib/AgentZero" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-text">
                <Github size={14} /> GitHub
              </a>
            </nav>
          </div>
          <div className="border-t border-border py-3 text-center text-xs text-muted/70">
            MIT licensed · Scoring v1 (50 correctness / 20 regression / 15 quality / 10 efficiency / 5 reliability)
          </div>
        </footer>
      </body>
    </html>
  );
}
