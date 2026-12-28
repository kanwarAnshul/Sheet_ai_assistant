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
  downloadOriginal,
  fetchCurrentUser,
  importGoogleSheet,
  listFiles,
  startTask,
  uploadSpreadsheet,
} from "@/lib/api";

const ACCEPTED_UPLOAD_TYPES = ".xlsx,.csv,.pdf,.docx,.txt,.md,.json,.png,.jpg,.jpeg,.webp,.gif";

function fileKindBadge(name: string): { label: string; className: string } {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "xlsx" || ext === "csv")
    return { label: ext.toUpperCase(), className: "bg-[#e7f5ef] text-[#167557] border-[#bfe5d4]" };
  if (ext === "pdf")
    return { label: "PDF", className: "bg-[#fdecec] text-[#b91c1c] border-[#f2d6d6]" };
  if (ext === "docx")
    return { label: "DOCX", className: "bg-[#e8eefc] text-[#1d4ed8] border-[#c7d7f8]" };
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext))
    return { label: "IMG", className: "bg-[#fdf3e0] text-[#975a16] border-[#f0deb8]" };
  return { label: ext.toUpperCase() || "TXT", className: "bg-[#eef3f1] text-[#3f5f55] border-[#dbeae3]" };
}

export default function FilesPage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [importingSheet, setImportingSheet] = useState(false);
  const [creatingBlank, setCreatingBlank] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [sheetUrl, setSheetUrl] = useState("");
  const [sheetName, setSheetName] = useState("");
  const [sheetPrompt, setSheetPrompt] = useState("");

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

  async function handleImportGoogleSheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = sheetUrl.trim();
    if (!url) return;

    setError(null);
    setWarnings([]);
    setImportingSheet(true);

    try {
      const result = await importGoogleSheet({
        googleSheetUrl: url,
        ...(sheetName.trim() ? { name: sheetName.trim() } : {}),
      });
      if (result.warnings.length > 0) {
        setWarnings(result.warnings);
      }
      setSheetUrl("");
      setSheetName("");

      const prompt = sheetPrompt.trim();
      setSheetPrompt("");
      if (prompt) {
        const task = await startTask(result.file.id, prompt);
        router.push(`/workspace/${result.file.id}?task=${encodeURIComponent(task.task.id)}`);
      } else {
        router.push(`/workspace/${result.file.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import Google Sheet.");
    } finally {
      setImportingSheet(false);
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
              Your files
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[#567268]">
              Upload Excel (`.xlsx`, `.csv`), documents (`.pdf`, `.docx`, `.txt`, `.md`, `.json`), or
              images (`.png`, `.jpg`, `.webp`, `.gif`) — up to 10 MB. Documents open as a sheet you can
              preview, edit with AI, and export. Originals are never overwritten.
            </p>
          </div>

          <label className="inline-flex cursor-pointer items-center justify-center rounded-md bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557]">
            <span>{uploading ? "Uploading..." : "Upload file"}</span>
            <input
              type="file"
              accept={ACCEPTED_UPLOAD_TYPES}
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

        <section className="rounded-lg border border-[#b7dccb] bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#16322a]">Import from Google Sheets</h2>
              <p className="mt-1 text-xs text-[#567268]">
                Paste a shared Google Sheet link and ask SheetKrova to work on it right away.
              </p>
            </div>
            <span className="rounded-full bg-[#edf8f3] px-2.5 py-1 text-[11px] font-medium text-[#1f6f56]">
              All tabs imported
            </span>
          </div>

          <form onSubmit={handleImportGoogleSheet} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                inputMode="url"
                required
                value={sheetUrl}
                onChange={(e) => setSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                aria-label="Google Sheet link"
                className="rounded-md border border-[#cfe0d8] px-3 py-2 text-sm focus:border-[#1f8f6a] focus:outline-none focus:ring-2 focus:ring-[#cfe7dc] sm:col-span-8"
              />
              <input
                type="text"
                value={sheetName}
                onChange={(e) => setSheetName(e.target.value)}
                placeholder="File name (optional)"
                aria-label="Imported file name"
                className="rounded-md border border-[#cfe0d8] px-3 py-2 text-sm focus:border-[#1f8f6a] focus:outline-none focus:ring-2 focus:ring-[#cfe7dc] sm:col-span-2"
              />
              <button
                type="submit"
                disabled={importingSheet}
                className="rounded-md bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557] disabled:opacity-50 sm:col-span-2"
              >
                {importingSheet ? "Importing..." : "Import sheet"}
              </button>
            </div>

            <input
              type="text"
              value={sheetPrompt}
              onChange={(e) => setSheetPrompt(e.target.value)}
              placeholder="Optional first prompt (e.g. Remove duplicates and summarize sales by region)"
              aria-label="Optional first prompt"
              className="w-full rounded-md border border-[#cfe0d8] px-3 py-2 text-sm focus:border-[#1f8f6a] focus:outline-none focus:ring-2 focus:ring-[#cfe7dc]"
            />
            <p className="text-xs text-[#6a857c]">
              Make sure the sheet is set to <span className="font-medium text-[#3f5f55]">Anyone with the link → Viewer</span> in Google Sheets. Imports are read-only copies; edits stay in SheetKrova as versioned snapshots.
            </p>
          </form>
        </section>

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
              No files yet. Paste a Google Sheet link, upload a spreadsheet, document, or image, or create a blank sheet above.
            </div>
          ) : (
            <ul className="divide-y divide-[#e3ece8]">
              {files.map((file) => (
                <li
                  key={file.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-[#f6fbf8]/70"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/workspace/${file.id}`}
                        className="text-sm font-semibold text-[#16322a] hover:underline"
                      >
                        {file.name}
                      </Link>
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide ${fileKindBadge(file.name).className}`}
                      >
                        {fileKindBadge(file.name).label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6a857c]">
                      Version {file.latest_version ?? 1} · Uploaded{" "}
                      {new Date(file.created_at).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadOriginal(file.id, file.name).catch((err) =>
                          setError(err instanceof Error ? err.message : "Download failed.")
                        )
                      }
                      className="rounded-md border border-[#cfe0d8] px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#edf5f1]"
                    >
                      Original
                    </button>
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
