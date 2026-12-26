"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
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

export default function ReviewPage() {
  const params = useParams<{ id: string; taskId: string }>();
  const router = useRouter();
  const fileId = params.id;
  const taskId = params.taskId;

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
    <div className="min-h-screen bg-slate-50">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href={`/workspace/${fileId}`}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              ← Back to workspace
            </Link>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
              Review proposed changes
            </h1>
            {diff?.summary ? (
              <p className="mt-1 text-sm text-slate-600">{diff.summary}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || diff?.status !== "review"}
              onClick={handleReject}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Reject
            </button>
            <button
              type="button"
              disabled={submitting || diff?.status !== "review"}
              onClick={handleApprove}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-40"
            >
              {submitting ? "Saving..." : "Approve & save new version"}
            </button>
          </div>
        </div>

        {error ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {message ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        ) : null}

        {diff ? (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Operations</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">{diff.operationCount}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Rows added</p>
                <p className="mt-1 text-xl font-semibold text-emerald-700">{diff.totalRowsAdded}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Rows removed</p>
                <p className="mt-1 text-xl font-semibold text-amber-700">{diff.totalRowsRemoved}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Cells changed</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">{diff.totalCellsChanged}</p>
              </div>
            </div>

            {taskData && taskData.task.operations.length > 0 ? (
              <form
                onSubmit={handleSaveWorkflow}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4"
              >
                <span className="text-sm font-medium text-slate-700">Save as reusable workflow:</span>
                <input
                  type="text"
                  required
                  value={workflowName}
                  onChange={(e) => setWorkflowName(e.target.value)}
                  placeholder="e.g. Clean weekly export"
                  className="min-w-[220px] flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={savingWorkflow}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  {savingWorkflow ? "Saving..." : "Save workflow"}
                </button>
              </form>
            ) : null}

            <div className="space-y-6">
              {diff.sheets.map((section) => (
                <section
                  key={section.sheet}
                  className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-900">
                      {section.sheet}
                      <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium uppercase text-slate-600">
                        {section.status}
                      </span>
                    </h2>
                    <span className="text-xs text-slate-500">
                      Rows: {section.beforeRowCount} → {section.afterRowCount}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Before (first 20 rows)
                      </h3>
                      <div className="overflow-x-auto rounded border border-slate-200">
                        <table className="min-w-full divide-y divide-slate-200 text-xs">
                          <thead className="bg-slate-50">
                            <tr>
                              {section.beforeColumns.map((c) => (
                                <th key={c} className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-slate-600">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {section.beforeSample.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="whitespace-nowrap px-2 py-1 text-slate-700">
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
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                        After (first 20 rows)
                      </h3>
                      <div className="overflow-x-auto rounded border border-emerald-200">
                        <table className="min-w-full divide-y divide-emerald-100 text-xs">
                          <thead className="bg-emerald-50">
                            <tr>
                              {section.afterColumns.map((c) => (
                                <th key={c} className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-emerald-900">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {section.afterSample.map((row, rIdx) => (
                              <tr key={rIdx}>
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="whitespace-nowrap px-2 py-1 text-slate-800">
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
          <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Loading review diff...
          </div>
        )}
      </main>
    </div>
  );
}
