"use client";
import { useState } from "react";
import CodeInput from "@/components/ui/CodeInput";

// Mirrors the admin 2FA page's pattern, with one improvement: takes the
// user's actual current twoFactorEnabled state as a prop, so returning to
// Settings after enabling it shows "enabled" immediately rather than
// looking like it was never set up. Entirely opt-in — nothing here runs
// unless the user clicks "Set up 2FA" themselves.
export default function TwoFactorSettings({ initialEnabled }: { initialEnabled: boolean }) {
  const [secret, setSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "setup" | "enabled" | "confirmDisable">(initialEnabled ? "enabled" : "idle");
  const [disableCode, setDisableCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function startSetup() {
    setLoading(true);
    setError("");
    const res = await fetch("/api/profile/2fa/setup", { method: "POST" });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    setSecret(data.secret);
    setOtpauthUri(data.otpauthUri);
    setStatus("setup");
  }

  // overrideCode lets CodeInput's onComplete pass the just-typed digits
  // straight through instead of reading them back off state, which wouldn't
  // have committed yet in the same tick as setCode.
  async function confirmSetup(overrideCode?: string) {
    setLoading(true);
    setError("");
    const res = await fetch("/api/profile/2fa/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: overrideCode ?? code }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    setStatus("enabled");
  }

  async function disable(overrideCode?: string) {
    setLoading(true);
    setError("");
    const res = await fetch("/api/profile/2fa/disable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: overrideCode ?? disableCode }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    setDisableCode("");
    setStatus("idle");
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 mb-5">
      <h3 className="text-base font-semibold text-ink mb-1">Two-Factor Authentication</h3>
      <p className="text-sm text-ink/50 mb-4">
        Optional — adds a second step at login using an authenticator app (Google Authenticator, Authy, 1Password, etc.). Entirely your choice; nothing changes unless you set it up below.
      </p>

      {error && <p className="text-xs text-coral mb-3">{error}</p>}

      {status === "idle" && (
        <button onClick={startSetup} disabled={loading} className="bg-ink text-white text-sm font-semibold px-5 py-2.5 rounded-xl disabled:opacity-60">
          {loading ? "Starting..." : "Set up 2FA"}
        </button>
      )}

      {status === "setup" && (
        <div className="bg-muted rounded-2xl p-5 space-y-3">
          <p className="text-sm text-ink/70">Scan this with your authenticator app:</p>
          <div className="bg-white rounded-lg p-3 border border-line-2 w-fit mx-auto">
            {/* eslint-disable-next-line @next/next/no-img-element -- external QR image API, not a Next-optimizable local/remote asset */}
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(otpauthUri)}`}
              alt="Scan this QR code with your authenticator app"
              width={200}
              height={200}
            />
          </div>
          <p className="text-xs text-ink/40 text-center">Or enter this key manually if you&apos;d rather not use the QR image:</p>
          <div className="bg-white rounded-lg px-3 py-2 font-mono text-sm text-ink break-all border border-line-2">{secret}</div>
          <p className="text-sm text-ink/70 pt-2">Then enter the 6-digit code it generates to confirm:</p>
          <CodeInput
            value={code}
            onChange={setCode}
            onComplete={(digits) => confirmSetup(digits)}
            placeholder="123456"
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm text-center tracking-[0.3em] bg-white"
          />
          <div className="flex gap-2">
            <button onClick={() => confirmSetup()} disabled={loading || code.length !== 6} className="bg-gold text-ink text-sm font-semibold px-5 py-2.5 rounded-xl disabled:opacity-50">
              {loading ? "Verifying..." : "Confirm and enable"}
            </button>
            <button onClick={() => setStatus("idle")} className="text-xs text-ink/50 font-semibold">Cancel</button>
          </div>
        </div>
      )}

      {status === "enabled" && (
        <div className="bg-teal/10 border border-teal/30 rounded-2xl p-5">
          <p className="text-sm text-ink mb-3">2FA is enabled on your account.</p>
          <button onClick={() => setStatus("confirmDisable")} disabled={loading} className="text-coral text-xs font-semibold">
            Disable 2FA
          </button>
        </div>
      )}

      {status === "confirmDisable" && (
        <div className="bg-muted rounded-2xl p-5 space-y-3">
          <p className="text-sm text-ink/70">Enter your current 6-digit code to confirm disabling 2FA:</p>
          <CodeInput
            value={disableCode}
            onChange={setDisableCode}
            onComplete={(digits) => disable(digits)}
            placeholder="123456"
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm text-center tracking-[0.3em] bg-white"
          />
          <div className="flex gap-2">
            <button onClick={() => disable()} disabled={loading || disableCode.length !== 6} className="bg-coral text-white text-sm font-semibold px-5 py-2.5 rounded-xl disabled:opacity-50">
              {loading ? "Disabling..." : "Confirm disable"}
            </button>
            <button onClick={() => { setStatus("enabled"); setDisableCode(""); setError(""); }} className="text-xs text-ink/50 font-semibold">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
