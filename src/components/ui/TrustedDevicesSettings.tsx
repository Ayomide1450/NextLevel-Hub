"use client";
import { useState, useEffect } from "react";
import { signOut } from "next-auth/react";
import { ShieldAlert, Laptop } from "lucide-react";
import { describeUserAgent } from "@/lib/parse-user-agent";
import { formatDateTime } from "@/lib/format";

type Device = {
  id: string;
  userAgent: string | null;
  lastIp: string | null;
  lastCountry: string | null;
  lastUsedAt: string;
};

export default function TrustedDevicesSettings() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [loggingOutEverywhere, setLoggingOutEverywhere] = useState(false);

  useEffect(() => {
    fetch("/api/account/sessions")
      .then((res) => (res.ok ? res.json() : { devices: [] }))
      .then((data) => setDevices(data.devices ?? []))
      .catch(() => setDevices([]));
  }, []);

  async function handleRemove(id: string) {
    setRemovingId(id);
    try {
      const res = await fetch(`/api/account/sessions/${id}`, { method: "DELETE" });
      if (res.ok) setDevices((prev) => (prev ?? []).filter((d) => d.id !== id));
    } finally {
      setRemovingId(null);
    }
  }

  async function handleLogoutEverywhere() {
    setLoggingOutEverywhere(true);
    try {
      await fetch("/api/account/logout-everywhere", { method: "POST" });
    } finally {
      await signOut({ callbackUrl: "/login" });
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 mb-5">
      <h3 className="text-base font-semibold text-ink mb-1">Trusted devices</h3>
      <p className="text-sm text-ink/50 mb-4">
        Devices that have signed in and passed email verification. If you don&apos;t recognize one, remove it below
        and use <strong>Log out everywhere</strong> (in the Session section) to immediately end every active session.
      </p>

      {devices === null && <p className="text-sm text-ink/40">Loading...</p>}
      {devices !== null && devices.length === 0 && (
        <p className="text-sm text-ink/40">No devices on file yet — this fills in the next time you log in with email/password.</p>
      )}

      <div className="space-y-2.5">
        {devices?.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-3 bg-muted rounded-xl px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-lg bg-white flex items-center justify-center flex-shrink-0">
                <Laptop size={16} className="text-ink/60" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink truncate">{describeUserAgent(d.userAgent)}</div>
                <div className="text-xs text-ink/50 truncate">
                  Last active {formatDateTime(d.lastUsedAt)}
                  {(d.lastCountry || d.lastIp) && ` · ${[d.lastCountry, d.lastIp].filter(Boolean).join(" · ")}`}
                </div>
              </div>
            </div>
            <button
              onClick={() => handleRemove(d.id)}
              disabled={removingId === d.id}
              className="text-xs font-semibold text-coral shrink-0 disabled:opacity-60"
            >
              {removingId === d.id ? "Removing..." : "Remove"}
            </button>
          </div>
        ))}
      </div>

      {devices !== null && devices.length > 0 && (
        <button
          onClick={handleLogoutEverywhere}
          disabled={loggingOutEverywhere}
          className="flex items-center gap-1.5 text-xs font-semibold text-coral mt-4 disabled:opacity-60"
        >
          <ShieldAlert size={13} />
          {loggingOutEverywhere ? "Logging out everywhere..." : "See something you don't recognize? Log out everywhere now"}
        </button>
      )}
    </div>
  );
}
