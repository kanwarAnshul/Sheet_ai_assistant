"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, ApiError } from "@/lib/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { LogoMark } from "@/components/Logo";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const supabase = getSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(signInError.message);
        return;
      }

      try {
        await fetchCurrentUser();
      } catch (err) {
        await supabase.auth.signOut();
        if (err instanceof ApiError && err.code === "NOT_INVITED") {
          setError("This email is not invited to SheetAgent. Contact your admin.");
          return;
        }
        throw err;
      }

      router.replace("/files");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#0f172a] px-4 py-8">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl items-center justify-center">
        <div className="grid w-full overflow-hidden rounded-3xl border border-[#334155] bg-[#1e293b] shadow-[0_20px_50px_rgba(0,0,0,0.4)] lg:grid-cols-2">
          <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-12">
            <Link href="/" className="mb-8 inline-flex items-center gap-2.5 self-start">
              <LogoMark variant="light" className="h-11 w-11 drop-shadow-[0_4px_12px_rgba(0,0,0,0.45)]" />
              <span className="text-xl font-bold tracking-tight text-[#f1f5f9]">Sheet<span className="text-[#F5B82E]">Agent</span></span>
            </Link>

            <p className="section-label">Welcome back</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[#f1f5f9]">Sign in to your workspace</h1>
            <p className="mt-2 text-sm leading-6 text-[#94a3b8]">Access your files, run AI tasks, and review changes safely.</p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-4">
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-[#29443c]">Work email</label>
                <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className="input mt-1.5" />
              </div>
              <div>
                <label htmlFor="password" className="block text-sm font-medium text-[#29443c]">Password</label>
                <input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input mt-1.5" />
              </div>

              {error ? (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</div>
              ) : null}

              <button type="submit" disabled={loading} className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60">
                {loading ? "Signing in..." : "Sign in"}
              </button>
            </form>

            <p className="mt-6 text-sm text-[#5f7b72]">
              No account yet?{" "}
              <Link href="/signup" className="font-semibold text-[#1f8f6a] hover:text-[#167557]">Create one</Link>
            </p>
          </div>

          <div className="hidden flex-col justify-between bg-[#1e3a8a] p-10 text-white lg:flex">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#cfeade]">SheetAgent</p>
              <h2 className="mt-4 text-3xl font-semibold leading-tight">Clean data. Clear decisions.</h2>
              <p className="mt-4 max-w-sm text-sm leading-7 text-[#d9eee6]">Your AI spreadsheet assistant that shows every change before it happens.</p>
            </div>
            <div className="space-y-3">
              {["Upload XLSX/CSV files", "Run tasks in plain English", "Review diffs before applying"].map((t) => (
                <div key={t} className="flex items-center gap-3 text-sm text-[#e5f3ee]">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/15">
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </span>
                  {t}
                </div>
              ))}
            </div>
            <p className="text-xs text-[#bfe0d3]">Private by default · Human-in-the-loop AI</p>
          </div>
        </div>
      </div>
    </main>
  );
}