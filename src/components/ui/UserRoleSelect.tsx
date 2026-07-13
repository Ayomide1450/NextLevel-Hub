"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function UserRoleSelect({ id, role }: { id: string; role: string }) {
  const router = useRouter();
  const [updating, setUpdating] = useState(false);

  async function updateRole(newRole: string) {
    setUpdating(true);
    await fetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: newRole }),
    });
    router.refresh();
    setUpdating(false);
  }

  return (
    <select
      value={role}
      disabled={updating}
      onChange={(e) => updateRole(e.target.value)}
      className="font-mono text-[11px] border border-line rounded-md px-2 py-1 bg-white"
    >
      <option value="USER">USER</option>
      <option value="PREMIUM">PREMIUM</option>
    </select>
  );
}
