"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { ExportFormat, PreviewResponse, Profile } from "@sheetagent/shared";
import { AppHeader } from "@/components/AppHeader";
import { AttachmentPicker } from "@/components/AttachmentPicker";
import { SheetPreviewTable } from "@/components/SheetPreviewTable";
import {
  ApiError,
  downloadExport,
  fetchCurrentUser,
  fetchPreview,
  fetchTask,
  replyTask,
  startTask,
  stopTask,
  uploadAttachments,
  type TaskApiResponse,
} from "@/lib/api";

const PAGE_SIZE = 50;

export default function WorkspaceClient() {
  const router = useRouter();
  const [fileId, setFileId] = useState("");
  useEffect(() => {
    setFileId(window.location.pathname.split("/").filter(Boolean)[1] ?? "");
  }, []);

  const [user, setUser] = useState<Profile | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [activeSheet, setActiveSheet] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [promptText, setPromptText] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [replyText, setReplyText] = useState("");
  const [agentTask, setAgentTask] = useState<TaskApiResponse | null>(null);
  const [runningAgent, setRunningAgent] = useState(false);

  const loadPreview = useCallback(
    async (sheet?: string, nextPage = 1) => {
      setLoading(true);
      setError(null);
      try {
        const [meRes, previewRes] = await Promise.all([
          fetchCurrentUser(),
          fetchPreview({ fileId, sheet, page: nextPage, pageSize: PAGE_SIZE }),
        ]);
        setUser(meRes.user);
        setPreview(previewRes);
        setActiveSheet(previewRes.activeSheet);
        setPage(previewRes.page);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load spreadsheet preview.");
      } finally {
        setLoading(false);
      }
    },
    [fileId, router]
  );

  useEffect(() => {
    if (fileId) {
      loadPreview(undefined, 1);
    }
  }, [fileId, loadPreview]);

  // When a task is started right after importing a Google Sheet link, show and
  // poll it so the user lands directly on the agent's progress and review screen.
  useEffect(() => {
    if (!fileId) return;
    const taskId = new URLSearchParams(window.location.search).get("task");
    if (!taskId) return;

    let cancelled = false;
    (async () => {
      try {
        let current = await fetchTask(taskId);
        if (cancelled) return;
        setAgentTask(current);
        const deadline = Date.now() + 15 * 60 * 1000;
        while (current.task.status === "running" && Date.now() < deadline && !cancelled) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          try {
            current = await fetchTask(taskId);
          } catch {
            continue;
          }
          if (!cancelled) setAgentTask(current);
        }
      } catch {
        // The task may not exist yet in scaled mode; the user can start a new one.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  function handleSelectSheet(sheetName: string) {
    loadPreview(sheetName, 1);
  }

  function handleChangePage(nextPage: number) {
    loadPreview(activeSheet, nextPage);
  }

  async function handleExport(format: ExportFormat) {
    setError(null);
    try {
      await downloadExport({ fileId, format, sheet: activeSheet });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  }

  // In scaled mode task creation/reply return immediately (202, status
  // "running") and a worker executes the run. Poll until it settles into
  // review/waiting/failed so the UI works identically in both modes.
  async function pollTaskUntilSettled(initial: TaskApiResponse): Promise<TaskApiResponse> {
    let current = initial;
    const deadline = Date.now() + 15 * 60 * 1000;
    while (current.task.status === "running" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      try {
        current = await fetchTask(current.task.id);
      } catch {
        // transient poll failure: keep trying until the deadline
        continue;
      }
      setAgentTask(current);
    }
    return current;
  }

  async function handleAskAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!promptText.trim()) return;
    setError(null);
    setRunningAgent(true);
    try {
      const attachmentFileIds =
        attachments.length > 0 ? await uploadAttachments(attachments) : undefined;
      const res = await startTask(fileId, promptText.trim(), attachmentFileIds);
      setAgentTask(res);
      setPromptText("");
      setAttachments([]);
      await pollTaskUntilSettled(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Agent run failed.");
    } finally {
      setRunningAgent(false);
    }
  }

  async function handleReply(answerValue: string) {
    if (!agentTask || !answerValue.trim()) return;
    setError(null);
    setRunningAgent(true);
    try {
      const res = await replyTask(agentTask.task.id, answerValue.trim());
      setAgentTask(res);
      setReplyText("");
      await pollTaskUntilSettled(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reply.");
    } finally {
      setRunningAgent(false);
    }
  }

  async function handleStop() {
    if (!agentTask) return;
    setError(null);
    try {
      await stopTask(agentTask.task.id);
      setAgentTask((prev) =>
        prev ? { ...prev, task: { ...prev.task, status: "failed", error: "Run stopped by user." } } : null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop run.");
    }
  }

  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link href="/files" className="text-xs font-medium text-[#6a857c] hover:text-[#29443c]">
              ← Back to files
            </Link>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#16322a]">
              {preview?.file.name ?? "Loading..."}
            </h1>
            {preview ? (
              <p className="text-xs text-[#6a857c]">
                Version {preview.version} · {preview.totalRows.toLocaleString()} rows in{" "}
                <span className="font-medium text-[#3f5f55]">{preview.activeSheet}</span>
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/workspace/${fileId}/history`}
              className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8]"
            >
              History
            </Link>
            <button
              type="button"
              onClick={() => handleExport("xlsx")}
              className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8]"
            >
              Export XLSX
            </button>
            <button
              type="button"
              onClick={() => handleExport("csv")}
              className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8]"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport("pdf")}
              className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8]"
            >
              Export PDF
            </button>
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

        {preview && preview.warnings.length > 0 ? (
          <div className="rounded-md border border-[#f0deb8] bg-[#fffbf0] px-4 py-3 text-sm text-[#7a4b12]">
            <ul className="list-disc pl-5">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <section className="rounded-lg border border-[#dbeae3] bg-white p-4 shadow-sm">
          <form onSubmit={handleAskAgent} className="flex flex-col gap-3">
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Ask SheetKrova to clean, restructure, add formulas, or summarize... attach files with the paperclip"
                className="flex-1 rounded-md border border-[#cfe0d8] px-3 py-2 text-sm focus:border-[#1f8f6a] focus:outline-none focus:ring-2 focus:ring-[#cfe7dc]"
              />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={runningAgent || !promptText.trim()}
                className="rounded-md bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557] disabled:opacity-40"
              >
                {runningAgent ? "Running..." : "Ask agent"}
              </button>
              {agentTask && ["running", "waiting"].includes(agentTask.task.status) ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="rounded-md border border-[#f2d6d6] bg-white px-3 py-2 text-sm font-medium text-[#c43b3b] hover:bg-[#fdf5f5]"
                >
                  Stop
                </button>
              ) : null}
            </div>
            </div>
            <AttachmentPicker files={attachments} onChange={setAttachments} disabled={runningAgent} />
          </form>

          {agentTask ? (
            <div className="mt-4 space-y-3 border-t border-[#e6eeea] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium uppercase text-[#567268]">
                  Status: {agentTask.task.status} · {agentTask.steps.length} step(s)
                </span>
                {agentTask.task.status === "review" ? (
                  <Link
                    href={`/workspace/${fileId}/review/${agentTask.task.id}`}
                    className="rounded-md bg-[#1f8f6a] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#167557]"
                  >
                    Open review screen →
                  </Link>
                ) : null}
              </div>

              {agentTask.summary ? (
                <p className="rounded bg-[#f2faf7] px-3 py-2 text-sm text-[#165a45]">
                  {agentTask.summary}
                </p>
              ) : null}

              {agentTask.task.error ? (
                <p className="rounded bg-[#fdf5f5] px-3 py-2 text-sm text-[#c43b3b]">
                  {agentTask.task.error}
                </p>
              ) : null}

              {agentTask.task.status === "waiting" && agentTask.pendingQuestion ? (
                <div className="space-y-2 rounded-md border border-[#f0deb8] bg-[#fffbf0] p-3">
                  <p className="text-sm font-medium text-[#7a4b12]">
                    {agentTask.pendingQuestion.question}
                  </p>
                  {agentTask.pendingQuestion.choices && agentTask.pendingQuestion.choices.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {agentTask.pendingQuestion.choices.map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          disabled={runningAgent}
                          onClick={() => handleReply(choice)}
                          className="rounded border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-[#7a4b12] hover:bg-amber-100"
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Type your answer..."
                      className="flex-1 rounded border border-amber-300 bg-white px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={runningAgent || !replyText.trim()}
                      onClick={() => handleReply(replyText)}
                      className="rounded bg-amber-700 px-3 py-1 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-40"
                    >
                      Reply
                    </button>
                  </div>
                </div>
              ) : null}

              {agentTask.steps.length > 0 ? (
                <ol className="space-y-1 text-xs text-[#567268]">
                  {agentTask.steps.map((s) => (
                    <li key={`${s.step}-${s.tool}`} className="font-mono">
                      #{s.step} <span className="font-semibold text-[#29443c]">{s.tool}</span>
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          ) : null}
        </section>

        {preview ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#dbeae3] pb-3">
            {preview.sheets.map((sheet) => {
              const isActive = sheet.name === preview.activeSheet;
              return (
                <button
                  key={sheet.name}
                  type="button"
                  onClick={() => handleSelectSheet(sheet.name)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? "bg-[#1f8f6a] text-white"
                      : "border border-[#cfe0d8] bg-white text-[#3f5f55] hover:bg-[#edf5f1]"
                  }`}
                >
                  {sheet.name}
                  <span className={`ml-2 text-xs ${isActive ? "text-[#d4ebe2]" : "text-[#8aa39a]"}`}>
                    {sheet.rowCount.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-lg border border-[#dbeae3] bg-white p-10 text-center text-sm text-[#6a857c]">
            Loading sheet preview...
          </div>
        ) : preview ? (
          <>
            <SheetPreviewTable
              columns={preview.columns}
              rows={preview.rows}
              rowOffset={(preview.page - 1) * preview.pageSize}
            />

            <div className="flex items-center justify-between text-sm text-[#567268]">
              <span>
                Page {page} of {preview.totalPages} ({preview.totalRows.toLocaleString()} total rows)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => handleChangePage(page - 1)}
                  className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= preview.totalPages}
                  onClick={() => handleChangePage(page + 1)}
                  className="rounded-md border border-[#cfe0d8] bg-white px-3 py-1.5 text-xs font-medium text-[#3f5f55] hover:bg-[#f6fbf8] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
