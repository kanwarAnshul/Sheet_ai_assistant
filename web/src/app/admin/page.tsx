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
    if (!window.confirm("Remove this user's access to SheetKrova?")) return;
    setError(null);
    try {
      await removeAdminUser(userId);
      setUsers((prev) => prev.filter((u) => u.id !== userId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove user.");
    }
  }

  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <AppHeader userName={user?.name ?? user?.email} userRole={user?.role} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#16322a]">
            Admin panel
          </h1>
          <p className="mt-1 text-sm text-[#567268]">
            Manage invited users, view active limits, and trace recent activity.
          </p>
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

        {user?.role === "admin" ? (
          <>
            {limits ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                  <p className="text-xs text-[#6a857c]">Max file size</p>
                  <p className="mt-1 text-lg font-semibold text-[#16322a]">{limits.maxFileSizeMb} MB</p>
                </div>
                <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                  <p className="text-xs text-[#6a857c]">Max rows per sheet</p>
                  <p className="mt-1 text-lg font-semibold text-[#16322a]">{limits.maxRows.toLocaleString()}</p>
                </div>
                <div className="rounded-lg border border-[#dbeae3] bg-white p-4">
                  <p className="text-xs text-[#6a857c]">Rate limit</p>
                  <p className="mt-1 text-lg font-semibold text-[#16322a]">{limits.rateLimitPerMinute} req / min</p>
                </div>
              </div>
            ) : null}

            <section className="rounded-lg border border-[#dbeae3] bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-[#16322a]">Invite colleague</h2>
              <form onSubmit={handleInvite} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="rounded-md border border-[#cfe0d8] px-3 py-2 text-sm sm:col-span-5"
                />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Name (optional)"
                  className="rounded-md border border-[#cfe0d8] px-3 py-2 text-sm sm:col-span-3"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="rounded-md border border-[#cfe0d8] bg-white px-3 py-2 text-sm sm:col-span-2"
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="submit"
                  disabled={inviting}
                  className="rounded-md bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557] disabled:opacity-50 sm:col-span-2"
                >
                  {inviting ? "Sending..." : "Invite"}
                </button>
              </form>
            </section>

            <section className="rounded-lg border border-[#dbeae3] bg-white shadow-sm">
              <div className="border-b border-[#dbeae3] px-5 py-3">
                <h2 className="text-sm font-semibold text-[#16322a]">Users ({users.length})</h2>
              </div>
              <ul className="divide-y divide-[#e3ece8]">
                {users.map((u) => (
                  <li key={u.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <div>
                      <span className="font-medium text-[#16322a]">{u.name ?? u.id}</span>
                      <span className="ml-2 rounded bg-[#edf5f1] px-1.5 py-0.5 text-xs uppercase text-[#567268]">
                        {u.role}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={u.id === user.id}
                      onClick={() => handleRemove(u.id)}
                      className="rounded-md border border-[#f2d6d6] px-2.5 py-1 text-xs font-medium text-[#c43b3b] hover:bg-[#fdf5f5] disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="overflow-x-auto rounded-lg border border-[#dbeae3] bg-white shadow-sm">
              <div className="border-b border-[#dbeae3] px-5 py-3">
                <h2 className="text-sm font-semibold text-[#16322a]">Recent activity log</h2>
              </div>
              <table className="min-w-full divide-y divide-[#e3ece8] text-left text-xs">
                <thead className="bg-[#f6faf8] text-[#567268]">
                  <tr>
                    <th className="px-4 py-2 font-medium">Time</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Request</th>
                    <th className="px-4 py-2 font-medium">Ops</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2ef]">
                  {logs.map((entry) => (
                    <tr key={entry.id}>
                      <td className="whitespace-nowrap px-4 py-2 text-[#6a857c]">
                        {new Date(entry.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 font-medium uppercase text-[#3f5f55]">
                        {entry.status}
                      </td>
                      <td className="px-4 py-2 text-[#29443c]">{entry.request}</td>
                      <td className="px-4 py-2 text-[#567268]">{entry.operation_count}</td>
                    </tr>
                  ))}
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-[#6a857c]">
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
