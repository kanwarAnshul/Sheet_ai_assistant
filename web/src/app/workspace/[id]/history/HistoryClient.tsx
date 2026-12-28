"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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

export default function HistoryClient() {
  const router = useRouter();
  const [fileId, setFileId] = useState("");
  useEffect(() => {
    setFileId(window.location.pathname.split("/").filter(Boolean)[1] ?? "");
  }, []);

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
    <div className="min-h-screen bg-[#f6fbf8]">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href={`/workspace/${fileId}`}
              className="text-xs font-medium text-[#6a857c] hover:text-[#29443c]"
            >
              ← Back to workspace
            </Link>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#16322a]">
              History &amp; export{file ? `: ${file.name}` : ""}
            </h1>
            <p className="text-xs text-[#6a857c]">
              Restoring creates a new version so you can never lose previous work.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["xlsx", "csv", "pdf"] as ExportFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleExport(fmt)}
                className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium uppercase text-[#3f5f55] hover:bg-[#f6fbf8]"
              >
                Download {fmt}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-[#f2d6d6] bg-[#fdf5f5] px-4 py-3 text-sm text-[#c43b3b]"
          >
            {error}
          </div>
        ) : null}

        {message ? (
          <div className="rounded-md border border-[#cfe5d8] bg-[#f2faf7] px-4 py-3 text-sm text-[#1a6b52]">
            {message}
          </div>
        ) : null}

        <section className="rounded-lg border border-[#dbeae3] bg-white shadow-sm">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#6a857c]">Loading versions...</div>
          ) : versions.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#6a857c]">No versions found.</div>
          ) : (
            <ul className="divide-y divide-[#e3ece8]">
              {versions.map((v) => {
                const isLatest = v.number === latestNumber;
                return (
                  <li
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#16322a]">
                        Version {v.number}
                        {v.number === 1 ? (
                          <span className="ml-2 rounded bg-[#edf5f1] px-1.5 py-0.5 text-xs font-medium text-[#567268]">
                            Original
                          </span>
                        ) : null}
                        {isLatest ? (
                          <span className="ml-2 rounded bg-[#e6f5ee] px-1.5 py-0.5 text-xs font-medium text-[#1f7a5c]">
                            Latest
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6a857c]">
                        Saved {new Date(v.created_at).toLocaleString()}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={isLatest || restoring !== null}
                      onClick={() => handleRestore(v.number)}
                      className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8] disabled:opacity-40"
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
