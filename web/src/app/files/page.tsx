"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { FileSummary, Profile } from "@sheetagent/shared";
import { AppHeader } from "@/components/AppHeader";
import {
  ApiError,
  createBlankSpreadsheet,
  deleteFileById,
  fetchCurrentUser,
  listFiles,
  uploadSpreadsheet,
} from "@/lib/api";

export default function FilesPage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [creatingBlank, setCreatingBlank] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [blankName, setBlankName] = useState("");
  const [blankColumns, setBlankColumns] = useState("Name, Email, Status");

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [meRes, filesRes] = await Promise.all([fetchCurrentUser(), listFiles()]);
      setUser(meRes.user);
      setFiles(filesRes.files);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load files.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setWarnings([]);
    setUploading(true);
    try {
      const result = await uploadSpreadsheet(file);
      if (result.warnings.length > 0) {
        setWarnings(result.warnings);
      }
      await loadData();
      router.push(`/workspace/${result.file.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateBlank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setWarnings([]);
    setCreatingBlank(true);

    try {
      const columns = blankColumns
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);

      const result = await createBlankSpreadsheet({
        name: blankName.trim(),
        sheetName: "Sheet1",
        columns: columns.length > 0 ? columns : ["Column A", "Column B", "Column C"],
      });
      setBlankName("");
      router.push(`/workspace/${result.file.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create blank sheet.");
    } finally {
      setCreatingBlank(false);
    }
  }

  async function handleDelete(fileId: string, fileName: string) {
    const confirmed = window.confirm(`Delete "${fileName}" and all its versions?`);
    if (!confirmed) return;

    setError(null);
    try {
      await deleteFileById(fileId);
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete file.");
    }
  }

  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#16322a]">
              Your spreadsheets
            </h1>
            <p className="mt-1 text-sm text-[#567268]">
              Upload `.xlsx` or `.csv` files (up to 10 MB, 50,000 rows). Originals are never overwritten.
            </p>
          </div>

          <label className="inline-flex cursor-pointer items-center justify-center rounded-md bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557]">
            <span>{uploading ? "Uploading..." : "Upload file"}</span>
            <input
              type="file"
              accept=".xlsx,.csv"
              className="sr-only"
              disabled={uploading}
              onChange={handleFileUpload}
            />
          </label>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-[#f2d6d6] bg-[#fdf5f5] px-4 py-3 text-sm text-[#c43b3b]"
          >
            {error}
          </div>
        ) : null}

        {warnings.length > 0 ? (
          <div className="rounded-md border border-[#f0deb8] bg-[#fffbf0] px-4 py-3 text-sm text-[#7a4b12]">
            <ul className="list-disc pl-5">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <section className="rounded-lg border border-[#dbeae3] bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-[#16322a]">New blank sheet</h2>
          <form
            onSubmit={handleCreateBlank}
            className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12"
          >
            <input
              type="text"
              required
              value={blankName}
              onChange={(e) => setBlankName(e.target.value)}
              placeholder="File name (e.g. Weekly Report)"
              className="rounded-md border border-[#cfe0d8] px-3 py-2 text-sm sm:col-span-4 focus:border-[#1f8f6a] focus:outline-none focus:ring-2 focus:ring-[#cfe7dc]"
            />
            <input
              type="text"
              value={blankColumns}
              onChange={(e) => setBlankColumns(e.target.value)}
              placeholder="Comma-separated columns"
              className="rounded-md border border-[#cfe0d8] px-3 py-2 text-sm sm:col-span-6 focus:border-[#1f8f6a] focus:outline-none focus:ring-2 focus:ring-[#cfe7dc]"
            />
            <button
              type="submit"
              disabled={creatingBlank}
              className="rounded-md border border-[#cfe0d8] bg-white px-4 py-2 text-sm font-medium text-[#29443c] hover:bg-[#f6fbf8] disabled:opacity-50 sm:col-span-2"
            >
              {creatingBlank ? "Creating..." : "Create"}
            </button>
          </form>
        </section>

        <section className="rounded-lg border border-[#dbeae3] bg-white shadow-sm">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#6a857c]">Loading files...</div>
          ) : files.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#6a857c]">
              No files yet. Upload an `.xlsx` or `.csv` file or create a blank sheet above.
            </div>
          ) : (
            <ul className="divide-y divide-[#e3ece8]">
              {files.map((file) => (
                <li
                  key={file.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-[#f6fbf8]/70"
                >
                  <div>
                    <Link
                      href={`/workspace/${file.id}`}
                      className="text-sm font-semibold text-[#16322a] hover:underline"
                    >
                      {file.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-[#6a857c]">
                      Version {file.latest_version ?? 1} · Uploaded{" "}
                      {new Date(file.created_at).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={`/workspace/${file.id}`}
                      className="rounded-md border border-[#cfe0d8] px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#edf5f1]"
                    >
                      Open
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDelete(file.id, file.name)}
                      className="rounded-md border border-[#f2d6d6] px-3 py-1.5 text-xs font-medium text-[#c43b3b] hover:bg-[#fdf5f5]"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
