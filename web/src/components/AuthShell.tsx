"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { LogoMark } from "@/components/Logo";

/**
 * Shared professional auth layout (login/signup), matched to the app theme:
 * soft #f6fbf8 background, white form card, deep-green showcase panel with
 * the SheetKrova hero banner. Form logic stays in the pages; this owns the
 * frame, logo lockup, panel artwork, and trust/feature chrome.
 */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
  panelTitle,
  panelSubtitle,
  panelFeatures,
  panelFooter,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
  panelTitle: string;
  panelSubtitle: string;
  panelFeatures: string[];
  panelFooter: string;
}) {
  return (
    <main className="soft-grid hero-glow relative min-h-screen overflow-hidden bg-[#f6fbf8] px-4 py-6 sm:py-10">
      <div className="relative mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-6xl items-center justify-center">
        <div className="grid w-full overflow-hidden rounded-[2rem] border border-[#dbeae3] bg-white shadow-[0_24px_60px_rgba(22,50,42,0.12)] lg:grid-cols-2">
          {/* Form side */}
          <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-12">
            <Link href="/" className="mb-8 inline-flex items-center gap-2.5 self-start" aria-label="SheetKrova home">
              <LogoMark className="h-11 w-11 drop-shadow-[0_4px_10px_rgba(15,61,46,0.3)]" />
              <span className="text-xl font-bold tracking-tight text-[#16322a]">
                Sheet<span className="text-[#1f8f6a]">Krova</span>
              </span>
            </Link>

            <p className="section-label">{eyebrow}</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#16322a]">{title}</h1>
            <p className="mt-2 text-sm leading-6 text-[#567268]">{description}</p>

            <div className="mt-8">{children}</div>

            <div className="mt-6 text-sm text-[#567268]">{footer}</div>

            <p className="mt-auto pt-8 text-xs text-[#7a948b]">
              Protected by secure authentication · Your data stays in your workspace
            </p>
          </div>

          {/* Showcase side */}
          <div className="relative hidden flex-col gap-6 overflow-hidden bg-gradient-to-br from-[#0F3D2E] via-[#145944] to-[#167557] p-10 text-white lg:flex">
            <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#1f8f6a]/25 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-[#F5B82E]/10 blur-3xl" />

            <div className="relative">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#bfe5d4]">SheetKrova</p>
              <h2 className="mt-3 text-3xl font-bold leading-tight">{panelTitle}</h2>
              <p className="mt-3 max-w-md text-sm leading-7 text-[#d9eee6]">{panelSubtitle}</p>
            </div>

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/sheetkrova-hero-banner.jpg"
              alt="SheetKrova dashboard — clean, organize, and power your data with AI"
              className="relative w-full rounded-2xl border border-white/20 shadow-[0_20px_50px_rgba(0,0,0,0.35)]"
              loading="eager"
            />

            <ul className="relative space-y-3">
              {panelFeatures.map((t) => (
                <li key={t} className="flex items-center gap-3 text-sm font-medium text-[#e5f3ee]">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15">
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l4 4 10-9" />
                    </svg>
                  </span>
                  {t}
                </li>
              ))}
            </ul>

            <p className="relative mt-auto text-xs font-medium text-[#bfe5d4]">{panelFooter}</p>
          </div>
        </div>
      </div>
    </main>
  );
}

/** Password field with show/hide toggle, styled to the app theme inputs. */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  required = true,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  required?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-[#29443c]">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={visible ? "text" : "password"}
          required={required}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="input w-full pr-11"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-xl text-[#7a948b] transition hover:text-[#167557]"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            {visible ? (
              <>
                <path d="M9.9 4.24A9.5 9.5 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19M6.61 6.61A13.5 13.5 0 0 0 2 12s3 8 10 8a10.7 10.7 0 0 0 5.39-1.61" />
                <line x1="2" y1="2" x2="22" y2="22" />
                <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
              </>
            ) : (
              <>
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </>
            )}
          </svg>
        </button>
      </div>
    </div>
  );
}

export function AuthError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-[#f2d6d6] bg-[#fdf5f5] px-3.5 py-3 text-sm leading-6 text-[#c43b3b]"
    >
      <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4m0 4h.01" />
      </svg>
      <span>{error}</span>
    </div>
  );
}
