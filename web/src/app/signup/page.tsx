"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, signUp } from "@/lib/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    const trimmedEmail = email.trim();

    try {
      // 1) Create the account (confirmed user + member profile) via the API
      await signUp({
        name: name.trim() || undefined,
        email: trimmedEmail,
        password,
      });

      // 2) Sign in with the new credentials
      const supabase = getSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (signInError) {
        setError(
          "Account created, but sign-in failed. Please go to the login page and sign in."
        );
        return;
      }

      // 3) Verify the profile is usable, then enter the app
      await fetchCurrentUser();
      router.replace("/files");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create your account.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f6fbf8] px-4 py-8">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl items-center justify-center">
        <div className="grid w-full overflow-hidden rounded-3xl border border-[#dbeae3] bg-white shadow-[0_20px_50px_rgba(22,50,42,0.08)] lg:grid-cols-2">
          <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-12">
            <Link href="/" className="mb-8 inline-flex items-center gap-2.5 self-start">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f8f6a] text-sm font-bold text-white">SA</span>
              <span className="text-lg font-semibold tracking-tight text-[#16322a]">Sheet<span className="text-[#1f8f6a]">Agent</span></span>
            </Link>

            <p className="section-label">Get started</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[#16322a]">Create your account</h1>
            <p className="mt-2 text-sm leading-6 text-[#5f7b72]">Start cleaning, transforming, and analyzing spreadsheets in minutes.</p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-4">
              <div>
                <label htmlFor="name" className="block text-sm font-medium text-[#29443c]">
                  Full name <span className="font-normal text-[#7a948b]">(optional)</span>
                </label>
                <input
                  id="name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="input mt-1.5"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-[#29443c]">Work email</label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="input mt-1.5"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-[#29443c]">Password</label>
                <input
                  id="password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="input mt-1.5"
                />
              </div>

              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium text-[#29443c]">Confirm password</label>
                <input
                  id="confirmPassword"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="input mt-1.5"
                />
              </div>

              {error ? (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</div>
              ) : null}

              <button type="submit" disabled={loading} className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60">
                {loading ? "Creating account..." : "Create account"}
              </button>
            </form>

            <p className="mt-6 text-sm text-[#5f7b72]">
              Already have an account?{" "}
              <Link href="/login" className="font-semibold text-[#1f8f6a] hover:text-[#167557]">Sign in</Link>
            </p>
          </div>

          <div className="hidden flex-col justify-between bg-[#1f6f56] p-10 text-white lg:flex">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#cfeade]">SheetAgent</p>
              <h2 className="mt-4 text-3xl font-semibold leading-tight">Your spreadsheet work, simplified.</h2>
              <p className="mt-4 max-w-sm text-sm leading-7 text-[#d9eee6]">Tell the AI what you need. Review the result. Apply it with confidence.</p>
            </div>
            <div className="space-y-3">
              {["Clean messy data in seconds", "Transform columns without formulas", "Review every change before saving", "Keep version history automatically"].map((t) => (
                <div key={t} className="flex items-center gap-3 text-sm text-[#e5f3ee]">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/15">
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </span>
                  {t}
                </div>
              ))}
            </div>
            <p className="text-xs text-[#bfe0d3]">Free to start · No credit card required</p>
          </div>
        </div>
      </div>
    </main>
  );
}
