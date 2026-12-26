"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ExportFormat, FileSummary, Profile, VersionSummary } from "@sheetagent/shared";
import { AppHeader } from "@/components/AppHeader";
import {
  ApiError,
  downloadExport,
  fetchCurrentUser,
  listVersions,
  restoreVersion,
} from "@/lib/api";

export default function HistoryPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const fileId = params.id;

  const [user, setUser] = useState<Profile | null>(null);
  const [file, setFile] = useState<FileSummary | null>(null);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meRes, versionRes] = await Promise.all([
        fetchCurrentUser(),
        listVersions(fileId),
      ]);
      setUser(meRes.user);
      setFile(versionRes.file);
      setVersions(versionRes.versions);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load version history.");
    } finally {
      setLoading(false);
    }
  }, [fileId, router]);

  useEffect(() => {
    if (fileId) loadData();
  }, [fileId, loadData]);

  async function handleRestore(versionNumber: number) {
    setError(null);
    setMessage(null);
    setRestoring(versionNumber);
    try {
      const result = await restoreVersion(fileId, versionNumber);
      setMessage(
        `Restored version ${result.restoredFrom} as new version ${result.version.number}. Earlier versions remain intact.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore version.");
    } finally {
      setRestoring(null);
    }
  }

  async function handleExport(format: ExportFormat) {
    setError(null);
    try {
      await downloadExport({ fileId, format });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  }

  const latestNumber = versions.length > 0 ? Math.max(...versions.map((v) => v.number)) : 1;

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href={`/workspace/${fileId}`}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              ← Back to workspace
            </Link>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              History &amp; export{file ? `: ${file.name}` : ""}
            </h1>
            <p className="text-xs text-slate-500">
              Restoring creates a new version so you can never lose previous work.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["xlsx", "csv", "pdf"] as ExportFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleExport(fmt)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium uppercase text-slate-700 hover:bg-slate-50"
              >
                Download {fmt}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        ) : null}

        {message ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        ) : null}

        <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading versions...</div>
          ) : versions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No versions found.</div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {versions.map((v) => {
                const isLatest = v.number === latestNumber;
                return (
                  <li
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Version {v.number}
                        {v.number === 1 ? (
                          <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                            Original
                          </span>
                        ) : null}
                        {isLatest ? (
                          <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-700">
                            Latest
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Saved {new Date(v.created_at).toLocaleString()}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isLatest || restoring !== null}
                      onClick={() => handleRestore(v.number)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {restoring === v.number ? "Restoring..." : "Restore as new version"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
