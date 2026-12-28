"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, ApiError } from "@/lib/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { AuthError, AuthShell, PasswordField } from "@/components/AuthShell";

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
          setError("This email is not invited to SheetKrova. Contact your admin.");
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
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in to your workspace"
      description="Access your files, run AI tasks, and review every change safely before it is applied."
      panelTitle="Clean data. Clear decisions."
      panelSubtitle="Your AI spreadsheet assistant that shows every change before it happens — nothing touches your file until you approve it."
      panelFeatures={[
        "Upload Excel, PDF, Word, text & image files",
        "Run tasks in plain English",
        "Review diffs before applying",
      ]}
      panelFooter="Private by default · Human-in-the-loop AI"
      footer={
        <>
          No account yet?{" "}
          <Link href="/signup" className="font-semibold text-[#1f8f6a] hover:text-[#167557]">
            Create one free
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-[#29443c]">
            Work email
          </label>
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

        <PasswordField
          id="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />

        <AuthError error={error} />

        <button
          type="submit"
          disabled={loading}
          className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}