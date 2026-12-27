"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase";

interface AppHeaderProps {
  userName?: string | null;
  userRole?: "member" | "admin";
}

export function AppHeader({ userName, userRole }: AppHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();

  async function handleSignOut() {
    try {
      const supabase = getSupabaseBrowserClient();
      await supabase.auth.signOut();
    } finally {
      router.replace("/login");
    }
  }

  const nav = [
    { href: "/files", label: "Files" },
    { href: "/workflows", label: "Workflows" },
    ...(userRole === "admin" ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#dbeae3] bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-7">
          <Link href="/files" className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f8f6a] text-sm font-bold text-white shadow-sm">
              SA
            </span>
            <span className="text-lg font-semibold tracking-tight text-[#16322a]">
              Sheet<span className="text-[#1f8f6a]">Agent</span>
            </span>
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            {nav.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-2 font-medium transition ${
                    active
                      ? "bg-[#edf8f3] text-[#1a6b52]"
                      : "text-[#567268] hover:bg-[#f3f8f6] hover:text-[#16322a]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3 text-sm">
          {userName ? (
            <span className="hidden items-center gap-2 text-[#567268] sm:inline-flex">
              <span className="max-w-[180px] truncate">{userName}</span>
              {userRole === "admin" ? (
                <span className="rounded-full bg-[#edf8f3] px-2 py-0.5 text-[11px] font-semibold text-[#1f7a5c]">
                  Admin
                </span>
              ) : null}
            </span>
          ) : null}
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-xl border border-[#d3e5dc] bg-white px-3 py-2 text-sm font-medium text-[#3f5f55] hover:bg-[#f6fbf8] hover:text-[#16322a]"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
