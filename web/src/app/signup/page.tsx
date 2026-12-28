"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, signUp } from "@/lib/api";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { AuthError, AuthShell, PasswordField } from "@/components/AuthShell";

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
    <AuthShell
      eyebrow="Get started free"
      title="Create your account"
      description="Start cleaning, transforming, and analyzing spreadsheets and documents in minutes. No credit card required."
      panelTitle="Your spreadsheet work, simplified."
      panelSubtitle="Tell the AI what you need in plain English. Review the result. Apply it with confidence."
      panelFeatures={[
        "Clean messy data in seconds",
        "Transform columns without formulas",
        "Review every change before saving",
        "Keep version history automatically",
      ]}
      panelFooter="Free to start · No credit card required"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-[#1f8f6a] hover:text-[#167557]">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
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
          placeholder="At least 8 characters"
          autoComplete="new-password"
        />

        <PasswordField
          id="confirmPassword"
          label="Confirm password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
        />

        <AuthError error={error} />

        <button
          type="submit"
          disabled={loading}
          className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}
