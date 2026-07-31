"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import PasswordInput from "@/components/ui/PasswordInput";

type AdminRow = { id: string; name: string; email: string; role: string; createdAt: string };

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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setCreating(true);
    const res = await fetch("/api/admin/admins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    setCreating(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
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

  return (
    <>
      <form onSubmit={handleCreate} className="bg-white border border-line rounded-2xl p-6 mb-8 grid grid-cols-2 gap-3">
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
              <th className="px-5 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {initialAdmins.map((a) => (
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
                    <span aria-label="Role: Web Master (protected)" className="font-mono text-[11px] text-ink/50">WEB_MASTER</span>
                  ) : (
                    <select
                      aria-label={`Role for ${a.name}`}
                      defaultValue={a.role}
                      onChange={(e) => handleRoleChange(a.id, e.target.value)}
                      className="font-mono text-[11px] border border-line rounded-md px-2 py-1 bg-white"
                    >
                      <option value="STAFF">STAFF</option>
                      <option value="MANAGER">MANAGER</option>
                      <option value="MASTER">MASTER</option>
                    </select>
                  )}
                </td>
                <td className="px-5 py-3 text-right">
                  {a.id !== currentAdminId && a.role !== "WEB_MASTER" && (
                    <button onClick={() => handleRemove(a.id)} className="text-coral text-xs font-semibold">
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </>
  );
}
