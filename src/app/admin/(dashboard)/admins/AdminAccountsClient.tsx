"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import PasswordInput from "@/components/ui/PasswordInput";

type AdminRow = { id: string; name: string; email: string; role: string; createdAt: string; lastActiveAt: string | null; actionsLast30d: number };

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function formatLastActive(lastActiveAt: string | null): { label: string; online: boolean } {
  if (!lastActiveAt) return { label: "Never", online: false };
  const ms = Date.now() - new Date(lastActiveAt).getTime();
  if (ms < ONLINE_WINDOW_MS) return { label: "Online now", online: true };
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return { label: `${minutes}m ago`, online: false };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { label: `${hours}h ago`, online: false };
  const days = Math.floor(hours / 24);
  return { label: `${days}d ago`, online: false };
}

export default function AdminAccountsClient({
  currentAdminId,
  initialAdmins,
}: {
  currentAdminId: string;
  initialAdmins: AdminRow[];
}) {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "STAFF" });
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  // Keyed by admin id — holds the most recently generated invite link (see
  // /admin/login's own comment for what this unlocks) so it can be shown
  // and copied right in the row, rather than a modal for something this
  // small. Cleared implicitly by generating a new one for the same row.
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});
  const [invitingId, setInvitingId] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setCreating(true);
    const res = await fetch("/api/admin/admins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setCreating(false);
    if (!res.ok) {
      setError(data.error || "Couldn't create this admin account — please try again.");
      return;
    }
    setForm({ name: "", email: "", password: "", role: "STAFF" });
    router.refresh();
  }

  async function handleRoleChange(id: string, role: string) {
    await fetch(`/api/admin/admins/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    router.refresh();
  }

  async function handleRemove(id: string) {
    if (!confirm("Remove this admin account? They'll be signed out immediately.")) return;
    await fetch(`/api/admin/admins/${id}`, { method: "DELETE" });
    router.refresh();
  }

  async function handleInvite(id: string) {
    setInvitingId(id);
    try {
      const res = await fetch(`/api/admin/admins/${id}/invite`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setInviteLinks((prev) => ({ ...prev, [id]: data.url }));
    } finally {
      setInvitingId(null);
    }
  }

  return (
    <>
      <form onSubmit={handleCreate} className="bg-white border border-line rounded-2xl p-6 mb-8 grid sm:grid-cols-2 gap-3">
        <input
          aria-label="Full name"
          placeholder="Full name"
          required
          autoComplete="name"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <input
          aria-label="Email"
          type="email"
          placeholder="Email"
          required
          autoComplete="email"
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <PasswordInput
          aria-label="Password (8+ characters)"
          placeholder="Password (8+ characters)"
          required
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm"
        />
        <select
          aria-label="Role"
          value={form.role}
          onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
          className="border border-line-2 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="STAFF">Staff</option>
          <option value="MANAGER">Manager</option>
          <option value="MASTER">Master Admin</option>
        </select>
        {error && <p role="alert" aria-live="polite" className="col-span-2 text-coral text-sm">{error}</p>}
        <button
          type="submit"
          disabled={creating}
          className="col-span-2 bg-ink text-white rounded-lg py-2.5 text-sm font-semibold disabled:opacity-60"
        >
          {creating ? "Creating..." : "Create admin account"}
        </button>
      </form>

      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted text-left font-mono text-[11px] uppercase text-ink/50">
              <th className="px-5 py-3">Name</th>
              <th className="px-5 py-3">Email</th>
              <th className="px-5 py-3">Role</th>
              <th className="px-5 py-3">Last active</th>
              <th className="px-5 py-3">Actions (30d)</th>
              <th className="px-5 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {initialAdmins.map((a) => {
              const activity = formatLastActive(a.lastActiveAt);
              return (
              <tr key={a.id} className="border-t border-line">
                <td className="px-5 py-3 font-medium text-ink">
                  {a.name} {a.id === currentAdminId && <span className="text-ink/40 font-normal">(you)</span>}
                </td>
                <td className="px-5 py-3 text-ink/65">{a.email}</td>
                <td className="px-5 py-3">
                  {a.role === "WEB_MASTER" ? (
                    // WEB_MASTER is never assignable/changeable through this UI (see
                    // api/admin/admins/[id]/route.ts) — a plain <select> with no
                    // matching <option> would silently fall back to the first option,
                    // making a Web Master's row misleadingly display as "STAFF".
                    <span aria-label="Role: Web Master (protected)" className="font-mono text-[11px] text-ink/50">Web Master</span>
                  ) : (
                    <select
                      aria-label={`Role for ${a.name}`}
                      defaultValue={a.role}
                      onChange={(e) => handleRoleChange(a.id, e.target.value)}
                      className="font-mono text-[11px] border border-line rounded-md px-2 py-1 bg-white"
                    >
                      <option value="STAFF">Staff</option>
                      <option value="MANAGER">Manager</option>
                      <option value="MASTER">Master Admin</option>
                    </select>
                  )}
                </td>
                <td className="px-5 py-3">
                  <span className={`font-mono text-[11px] ${activity.online ? "text-teal font-semibold" : "text-ink/50"}`}>
                    {activity.online && <span className="inline-block w-1.5 h-1.5 rounded-full bg-teal mr-1.5 align-middle" />}
                    {activity.label}
                  </span>
                </td>
                <td className="px-5 py-3 font-mono text-[11px] text-ink/65">{a.actionsLast30d}</td>
                <td className="px-5 py-3 text-right">
                  <div className="flex items-center justify-end gap-3">
                    <button
                      onClick={() => handleInvite(a.id)}
                      disabled={invitingId === a.id}
                      className="text-ink/65 text-xs font-semibold hover:text-ink disabled:opacity-60"
                      title="Generate a device invite link — needed the first time this admin signs in from a new browser/device"
                    >
                      {invitingId === a.id ? "Generating..." : "Invite link"}
                    </button>
                    {a.id !== currentAdminId && a.role !== "WEB_MASTER" && (
                      <button onClick={() => handleRemove(a.id)} className="text-coral text-xs font-semibold">
                        Remove
                      </button>
                    )}
                  </div>
                  {inviteLinks[a.id] && (
                    <div className="mt-2 flex items-center gap-2 bg-muted rounded-lg px-3 py-2 max-w-[320px] ml-auto">
                      <code className="text-[11px] text-ink/75 flex-1 truncate">{inviteLinks[a.id]}</code>
                      <button
                        onClick={() => navigator.clipboard.writeText(inviteLinks[a.id])}
                        className="text-[11px] font-semibold text-ink/60 hover:text-ink shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </>
  );
}
