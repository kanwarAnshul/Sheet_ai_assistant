"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Profile, TaskDiffResponse } from "@sheetagent/shared";
import { AppHeader } from "@/components/AppHeader";
import {
  ApiError,
  applyTask,
  fetchCurrentUser,
  fetchTask,
  fetchTaskDiff,
  rejectTask,
  saveWorkflow,
  type TaskApiResponse,
} from "@/lib/api";

export default function ReviewClient() {
  const router = useRouter();
  const [fileId, setFileId] = useState("");
  const [taskId, setTaskId] = useState("");
  useEffect(() => {
    const seg = window.location.pathname.split("/").filter(Boolean);
    setFileId(seg[1] ?? "");
    setTaskId(seg[3] ?? "");
  }, []);

  const [user, setUser] = useState<Profile | null>(null);
  const [taskData, setTaskData] = useState<TaskApiResponse | null>(null);
  const [diff, setDiff] = useState<TaskDiffResponse | null>(null);
  const [workflowName, setWorkflowName] = useState("");
  const [savingWorkflow, setSavingWorkflow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [meRes, tRes, dRes] = await Promise.all([
        fetchCurrentUser(),
        fetchTask(taskId),
        fetchTaskDiff(taskId),
      ]);
      setUser(meRes.user);
      setTaskData(tRes);
      setDiff(dRes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load review.");
    }
  }, [router, taskId]);

  useEffect(() => {
    if (taskId) load();
  }, [load, taskId]);

  async function handleApprove() {
    setSubmitting(true);
    setError(null);
    try {
      await applyTask(taskId);
      router.push(`/workspace/${fileId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve changes.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject() {
    setSubmitting(true);
    setError(null);
    try {
      await rejectTask(taskId);
      router.push(`/workspace/${fileId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject changes.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveWorkflow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskData || taskData.task.operations.length === 0) return;
    setSavingWorkflow(true);
    setError(null);
    setMessage(null);
    try {
      await saveWorkflow(workflowName.trim(), taskData.task.operations);
      setMessage(`Saved workflow "${workflowName.trim()}". You can rerun it from Workflows.`);
      setWorkflowName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save workflow.");
    } finally {
      setSavingWorkflow(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href={`/workspace/${fileId}`}
              className="text-xs font-medium text-[#6a857c] hover:text-[#29443c]"
            >
              ← Back to workspace
            </Link>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#16322a]">
              Review proposed changes
            </h1>
            {diff?.summary ? (
              <p className="mt-1 text-sm text-[#567268]">{diff.summary}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || diff?.status !== "review"}
              onClick={handleReject}
              className="rounded-md border border-[#cfe0d8] bg-white px-4 py-2 text-sm font-medium text-[#3f5f55] hover:bg-[#f6fbf8] disabled:opacity-40"
            >
              Reject
            </button>
            <button
              type="button"
              disabled={submitting || diff?.status !== "review"}
              onClick={handleApprove}
              className="rounded-md bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557] disabled:opacity-40"
            >
              {submitting ? "Saving..." : "Approve & save new version"}
            </button>
          </div>
        </div>

        {error ? (
          <div className="rounded-md border border-[#f2d6d6] bg-[#fdf5f5] px-4 py-3 text-sm text-[#c43b3b]">
            {error}
          </div>
        ) : null}

        {message ? (
          <div className="rounded-md border border-[#cfe5d8] bg-[#f2faf7] px-4 py-3 text-sm text-[#1a6b52]">
            {message}
          </div>
        ) : null}

        {diff ? (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                <p className="text-xs text-[#6a857c]">Operations</p>
                <p className="mt-1 text-xl font-semibold text-[#16322a]">{diff.operationCount}</p>
              </div>
              <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                <p className="text-xs text-[#6a857c]">Rows added</p>
                <p className="mt-1 text-xl font-semibold text-[#1f7a5c]">{diff.totalRowsAdded}</p>
              </div>
              <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                <p className="text-xs text-[#6a857c]">Rows removed</p>
                <p className="mt-1 text-xl font-semibold text-amber-700">{diff.totalRowsRemoved}</p>
              </div>
              <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                <p className="text-xs text-[#6a857c]">Cells changed</p>
                <p className="mt-1 text-xl font-semibold text-[#16322a]">{diff.totalCellsChanged}</p>
              </div>
            </div>

            {taskData && taskData.task.operations.length > 0 ? (
              <form
                onSubmit={handleSaveWorkflow}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-[#dbeae3] bg-white p-4"
              >
                <span className="text-sm font-medium text-[#3f5f55]">Save as reusable workflow:</span>
                <input
                  type="text"
                  required
                  value={workflowName}
                  onChange={(e) => setWorkflowName(e.target.value)}
                  placeholder="e.g. Clean weekly export"
                  className="min-w-[220px] flex-1 rounded-md border border-[#cfe0d8] px-3 py-1.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={savingWorkflow}
                  className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-sm font-medium text-[#29443c] hover:bg-[#f6fbf8] disabled:opacity-50"
                >
                  {savingWorkflow ? "Saving..." : "Save workflow"}
                </button>
              </form>
            ) : null}

            <div className="space-y-6">
              {diff.sheets.map((section) => (
                <section
                  key={section.sheet}
                  className="rounded-lg border border-[#dbeae3] bg-white p-5 shadow-sm"
                >
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-[#16322a]">
                      {section.sheet}
                      <span className="ml-2 rounded bg-[#edf5f1] px-2 py-0.5 text-xs font-medium uppercase text-[#567268]">
                        {section.status}
                      </span>
                    </h2>
                    <span className="text-xs text-[#6a857c]">
                      Rows: {section.beforeRowCount} → {section.afterRowCount}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#6a857c]">
                        Before (first 20 rows)
                      </h3>
                      <div className="overflow-x-auto rounded border border-[#dbeae3]">
                        <table className="min-w-full divide-y divide-[#e3ece8] text-xs">
                          <thead className="bg-[#f6faf8]">
                            <tr>
                              {section.beforeColumns.map((c) => (
                                <th key={c} className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-[#567268]">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#edf2ef]">
                            {section.beforeSample.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="whitespace-nowrap px-2 py-1 text-[#3f5f55]">
                                    {cell === null ? "" : String(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#1f7a5c]">
                        After (first 20 rows)
                      </h3>
                      <div className="overflow-x-auto rounded border border-[#cfe5d8]">
                        <table className="min-w-full divide-y divide-emerald-100 text-xs">
                          <thead className="bg-[#f2faf7]">
                            <tr>
                              {section.afterColumns.map((c) => (
                                <th key={c} className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-[#165a45]">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#edf2ef]">
                            {section.afterSample.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="whitespace-nowrap px-2 py-1 text-[#29443c]">
                                    {cell === null ? "" : String(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </section>
              ))}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-[#dbeae3] bg-white p-10 text-center text-sm text-[#6a857c]">
            Loading review diff...
          </div>
        )}
      </main>
    </div>
  );
}
