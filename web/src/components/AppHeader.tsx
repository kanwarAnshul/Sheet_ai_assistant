"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase";

interface AppHeaderProps {
  userName?: string | null;
  userRole?: "member" | "admin";
}

export function AppHeader({ userName, userRole }: AppHeaderProps) {
  const router = useRouter();

  async function handleSignOut() {
    try {
      const supabase = getSupabaseBrowserClient();
      await supabase.auth.signOut();
    } finally {
      router.replace("/login");
    }
  }

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/files" className="text-lg font-semibold tracking-tight text-slate-900">
            SheetAgent
          </Link>
          <nav className="flex items-center gap-4 text-sm text-slate-600">
            <Link href="/files" className="hover:text-slate-900">
              Files
            </Link>
            <Link href="/workflows" className="hover:text-slate-900">
              Workflows
            </Link>
            {userRole === "admin" ? (
              <Link href="/admin" className="hover:text-slate-900">
                Admin
              </Link>
            ) : null}
          </nav>
        </div>

        <div className="flex items-center gap-3 text-sm">
          {userName ? (
            <span className="hidden text-slate-600 sm:inline">
              {userName}
              {userRole === "admin" ? (
                <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                  Admin
                </span>
              ) : null}
            </span>
          ) : null}
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
