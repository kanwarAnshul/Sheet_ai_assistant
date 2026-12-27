"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { FileSummary, Profile, WorkflowRecord } from "@sheetagent/shared";
import { AppHeader } from "@/components/AppHeader";
import {
  ApiError,
  fetchCurrentUser,
  listFiles,
  listWorkflows,
  runWorkflow,
} from "@/lib/api";

export default function WorkflowsPage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [selectedFileByWorkflow, setSelectedFileByWorkflow] = useState<Record<string, string>>({});
  const [runningId, setRunningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [meRes, wfRes, filesRes] = await Promise.all([
        fetchCurrentUser(),
        listWorkflows(),
        listFiles(),
      ]);
      setUser(meRes.user);
      setWorkflows(wfRes.workflows);
      setFiles(filesRes.files);
      if (filesRes.files.length > 0) {
        const defaults: Record<string, string> = {};
        wfRes.workflows.forEach((wf) => {
          defaults[wf.id] = filesRes.files[0].id;
        });
        setSelectedFileByWorkflow(defaults);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load workflows.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRun(wfId: string) {
    const fileId = selectedFileByWorkflow[wfId];
    if (!fileId) {
      setError("Select a file to run this workflow on.");
      return;
    }
    setRunningId(wfId);
    setError(null);
    try {
      const res = await runWorkflow(wfId, fileId);
      router.push(`/workspace/${fileId}/review/${res.task.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Workflow run failed.");
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#16322a]">
            Saved workflows
          </h1>
          <p className="mt-1 text-sm text-[#567268]">
            Rerun a saved sequence of operations on any spreadsheet. Every run opens Review before saving.
          </p>
        </div>

        {error ? (
          <div className="rounded-md border border-[#f2d6d6] bg-[#fdf5f5] px-4 py-3 text-sm text-[#c43b3b]">
            {error}
          </div>
        ) : null}

        <section className="rounded-lg border border-[#dbeae3] bg-white shadow-sm">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#6a857c]">Loading workflows...</div>
          ) : workflows.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#6a857c]">
              No saved workflows yet. Run an agent task and click &ldquo;Save workflow&rdquo; on the Review screen.
            </div>
          ) : (
            <ul className="divide-y divide-[#e3ece8]">
              {workflows.map((wf) => (
                <li
                  key={wf.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#16322a]">{wf.name}</p>
                    <p className="text-xs text-[#6a857c]">
                      {Array.isArray(wf.operations) ? wf.operations.length : 0} operation(s)
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={selectedFileByWorkflow[wf.id] ?? ""}
                      onChange={(e) =>
                        setSelectedFileByWorkflow((prev) => ({
                          ...prev,
                          [wf.id]: e.target.value,
                        }))
                      }
                      className="rounded-md border border-[#cfe0d8] bg-white px-2.5 py-1.5 text-xs"
                    >
                      {files.length === 0 ? (
                        <option value="">No files uploaded</option>
                      ) : (
                        files.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={files.length === 0 || runningId !== null}
                      onClick={() => handleRun(wf.id)}
                      className="rounded-md bg-[#1f8f6a] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#167557] disabled:opacity-40"
                    >
                      {runningId === wf.id ? "Running..." : "Run"}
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
