"use client";
import { useState } from "react";
import CodeInput from "@/components/ui/CodeInput";

export default function Admin2FAPage() {
  const [secret, setSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "setup" | "enabled" | "confirmDisable">("idle");
  const [disableCode, setDisableCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function startSetup() {
    setLoading(true);
    setError("");
    const res = await fetch("/api/admin/2fa/setup", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Couldn't start 2FA setup — please try again.");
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
    const res = await fetch("/api/admin/2fa/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: overrideCode ?? code }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Couldn't confirm that code — please try again.");
      return;
    }
    setStatus("enabled");
  }

  async function disable(overrideCode?: string) {
    setLoading(true);
    setError("");
    const res = await fetch("/api/admin/2fa/disable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: overrideCode ?? disableCode }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Couldn't confirm that code — please try again.");
      return;
    }
    setDisableCode("");
    setStatus("idle");
  }

  return (
    <div className="max-w-lg">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Two-factor authentication</h2>
      <p className="text-sm text-ink/65 mb-6">Adds a second step at login using an authenticator app (Google Authenticator, Authy, 1Password, etc.).</p>

      {error && <p className="text-xs text-coral mb-3">{error}</p>}

      {status === "idle" && (
        <button onClick={startSetup} disabled={loading} className="bg-ink text-white text-sm font-semibold px-5 py-2.5 rounded-xl disabled:opacity-60">
          {loading ? "Starting..." : "Set up 2FA"}
        </button>
      )}

      {status === "setup" && (
        <div className="bg-white border border-line rounded-2xl p-5 space-y-3">
          <p className="text-sm text-ink/70">Scan this with your authenticator app:</p>
          <div className="bg-muted rounded-lg p-3 w-fit mx-auto">
            {/* eslint-disable-next-line @next/next/no-img-element -- external QR image API */}
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(otpauthUri)}`}
              alt="Scan this QR code with your authenticator app"
              width={200}
              height={200}
            />
          </div>
          <p className="text-xs text-ink/40 text-center">Or enter this key manually if you&apos;d rather not use the QR image:</p>
          <div className="bg-muted rounded-lg px-3 py-2 font-mono text-sm text-ink break-all">{secret}</div>
          <p className="text-sm text-ink/70 pt-2">Then enter the 6-digit code it generates to confirm:</p>
          <CodeInput
            value={code}
            onChange={setCode}
            onComplete={(digits) => confirmSetup(digits)}
            placeholder="123456"
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm text-center tracking-[0.3em]"
          />
          <button onClick={() => confirmSetup()} disabled={loading || code.length !== 6} className="bg-gold text-ink text-sm font-semibold px-5 py-2.5 rounded-xl disabled:opacity-50">
            {loading ? "Verifying..." : "Confirm and enable"}
          </button>
        </div>
      )}

      {status === "enabled" && (
        <div className="bg-teal/10 border border-teal/30 rounded-2xl p-5">
          <p className="text-sm text-ink mb-3">2FA is now enabled on your account.</p>
          <button onClick={() => setStatus("confirmDisable")} disabled={loading} className="text-coral text-xs font-semibold">
            Disable 2FA
          </button>
        </div>
      )}

      {status === "confirmDisable" && (
        <div className="bg-white border border-line rounded-2xl p-5 space-y-3">
          <p className="text-sm text-ink/70">Enter your current 6-digit code to confirm disabling 2FA:</p>
          <CodeInput
            value={disableCode}
            onChange={setDisableCode}
            onComplete={(digits) => disable(digits)}
            placeholder="123456"
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm text-center tracking-[0.3em]"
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
