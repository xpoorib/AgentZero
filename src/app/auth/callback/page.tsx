"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui";
export default function AuthCallbackPage() {
  const router = useRouter();
  useEffect(() => { const t = setTimeout(() => router.push("/dashboard"), 800); return () => clearTimeout(t); }, [router]);
  return <div className="mx-auto max-w-md px-4 py-20 text-center"><Spinner label="Completing sign-in…" /></div>;
}
