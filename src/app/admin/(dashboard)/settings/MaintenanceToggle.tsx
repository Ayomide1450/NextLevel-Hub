"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { formatDateTime } from "@/lib/format";

type State = {
  enabled: boolean;
  message: string | null;
  updatedAt: string | null;
  updatedByAdminName: string | null;
};

export default function MaintenanceToggle({ initial }: { initial: State }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [message, setMessage] = useState(initial.message || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function toggle(enabled: boolean) {
    if (enabled) {
      const confirmed = window.confirm(
        "This takes the entire site down for every visitor — only the admin panel and the Help Assistant chat widget stay reachable. Are you sure?"
      );
      if (!confirmed) return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/site-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, message: message.trim() || null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Couldn't update maintenance mode — please try again.");
        return;
      }
      const data = await res.json();
      setState(data);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 max-w-[640px]">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h3 className="text-base font-semibold text-ink flex items-center gap-2">
            Maintenance mode
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${state.enabled ? "bg-coral/15 text-coral" : "bg-teal/15 text-teal"}`}>
              {state.enabled ? "ON — site is down" : "OFF — site is live"}
            </span>
          </h3>
          <p className="text-sm text-ink/65 mt-1">
            While enabled, every visitor sees a maintenance page instead of the real site. The admin panel stays
            reachable so you can turn it back off, and the Help Assistant chat widget (bottom-right) keeps working
            so people can still reach support.
          </p>
          {state.updatedAt && (
            <p className="text-xs text-ink/40 mt-2">
              Last changed {formatDateTime(state.updatedAt)}
              {state.updatedByAdminName ? ` by ${state.updatedByAdminName}` : ""}.
            </p>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5 mb-4">
          {error}
        </div>
      )}

      <div className="mb-4">
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Custom message shown to visitors (optional)
        </label>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="e.g. We're upgrading our servers and will be back by 3pm WAT."
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm min-h-[80px]"
        />
      </div>

      {state.enabled ? (
        <button
          onClick={() => toggle(false)}
          disabled={saving}
          className="bg-teal text-white font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60"
        >
          {saving ? "Working..." : "Turn maintenance mode off"}
        </button>
      ) : (
        <button
          onClick={() => toggle(true)}
          disabled={saving}
          className="flex items-center gap-2 bg-coral text-white font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60"
        >
          <AlertTriangle size={15} />
          {saving ? "Working..." : "Turn maintenance mode on"}
        </button>
      )}
    </div>
  );
}
