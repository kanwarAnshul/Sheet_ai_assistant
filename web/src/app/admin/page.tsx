"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AdminLogEntry, Profile, UserRole } from "@sheetagent/shared";
import { AppHeader } from "@/components/AppHeader";
import {
  ApiError,
  fetchCurrentUser,
  inviteAdminUser,
  listAdminLogs,
  listAdminUsers,
  removeAdminUser,
} from "@/lib/api";

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [users, setUsers] = useState<Profile[]>([]);
  const [logs, setLogs] = useState<AdminLogEntry[]>([]);
  const [limits, setLimits] = useState<{
    maxFileSizeMb: number;
    maxRows: number;
    rateLimitPerMinute: number;
  } | null>(null);

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<UserRole>("member");
  const [inviting, setInviting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const meRes = await fetchCurrentUser();
      setUser(meRes.user);
      if (meRes.user.role !== "admin") {
        setError("Admin access is required to view this page.");
        return;
      }
      const [usersRes, logsRes] = await Promise.all([
        listAdminUsers(),
        listAdminLogs(),
      ]);
      setUsers(usersRes.users);
      setLimits(usersRes.limits);
      setLogs(logsRes.logs);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load admin panel.");
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviting(true);
    setError(null);
    setMessage(null);
    try {
      await inviteAdminUser({
        email: email.trim(),
        name: name.trim() || undefined,
        role,
      });
      setMessage(`Invitation sent to ${email.trim()}.`);
      setEmail("");
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not invite user.");
    } finally {
      setInviting(false);
    }
  }

  async function handleRemove(userId: string) {
    if (!window.confirm("Remove this user's access to SheetAgent?")) return;
    setError(null);
    try {
      await removeAdminUser(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove user.");
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Admin panel
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage invited users, view active limits, and trace recent activity.
          </p>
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

        {user?.role === "admin" ? (
          <>
            {limits ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Max file size</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">{limits.maxFileSizeMb} MB</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Max rows per sheet</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">{limits.maxRows.toLocaleString()}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Rate limit</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">{limits.rateLimitPerMinute} req / min</p>
                </div>
              </div>
            ) : null}

            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Invite colleague</h2>
              <form onSubmit={handleInvite} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-5"
                />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Name (optional)"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-3"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-2"
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="submit"
                  disabled={inviting}
                  className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 sm:col-span-2"
                >
                  {inviting ? "Sending..." : "Invite"}
                </button>
              </form>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Users ({users.length})</h2>
              </div>
              <ul className="divide-y divide-slate-200">
                {users.map((u) => (
                  <li key={u.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <div>
                      <span className="font-medium text-slate-900">{u.name ?? u.id}</span>
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs uppercase text-slate-600">
                        {u.role}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={u.id === user.id}
                      onClick={() => handleRemove(u.id)}
                      className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-3">
                <h2 className="text-sm font-semibold text-slate-900">Recent activity log</h2>
              </div>
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2 font-medium">Time</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Request</th>
                    <th className="px-4 py-2 font-medium">Ops</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((entry) => (
                    <tr key={entry.id}>
                      <td className="whitespace-nowrap px-4 py-2 text-slate-500">
                        {new Date(entry.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 font-medium uppercase text-slate-700">
                        {entry.status}
                      </td>
                      <td className="px-4 py-2 text-slate-800">{entry.request}</td>
                      <td className="px-4 py-2 text-slate-600">{entry.operation_count}</td>
                    </tr>
                  ))}
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        No activity recorded yet.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
