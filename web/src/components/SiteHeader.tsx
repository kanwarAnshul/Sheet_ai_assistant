"use client";

import Link from "next/link";
import { useState } from "react";
import { LogoMark } from "@/components/Logo";

const links = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#examples", label: "Examples" },
  { href: "#security", label: "Security" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-[#dbeae3] bg-white/90 backdrop-blur-md">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" onClick={() => setOpen(false)}>
          <LogoMark className="h-10 w-10 drop-shadow-[0_4px_10px_rgba(15,61,46,0.35)]" />
          <span className="text-lg font-bold tracking-tight text-[#16322a]">
            Sheet<span className="text-[#1f8f6a]">Agent</span>
          </span>
        </Link>

        <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-lg px-3.5 py-2 text-sm font-medium text-[#567268] hover:bg-[#f0f8f4] hover:text-[#16322a]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <Link
            href="/login"
            className="rounded-xl px-4 py-2 text-sm font-semibold text-[#2f5f52] hover:bg-[#eef7f2] hover:text-[#16322a]"
          >
            Log in
          </Link>
          <Link href="/signup" className="btn-primary !px-4 !py-2 text-sm">
            Get started free
          </Link>
        </div>

        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#dbeae3] text-[#29443c] hover:bg-[#f0f8f4] md:hidden"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>

      {open ? (
        <div className="border-t border-[#e3ece8] bg-white px-4 pb-5 pt-3 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 text-sm font-medium text-[#3f5f55] hover:bg-[#f0f8f4]"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Link href="/login" className="btn-secondary !py-2.5 text-sm" onClick={() => setOpen(false)}>
              Log in
            </Link>
            <Link href="/signup" className="btn-primary !py-2.5 text-sm" onClick={() => setOpen(false)}>
              Sign up free
            </Link>
          </div>
        </div>
      ) : null}
    </header>
  );
}
