"use client";
import { useState } from "react";

export default function SubscribeButton() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubscribe() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/payments/initialize", { method: "POST" });

      if (!res.ok) {
        // The server may have returned an HTML error page (500, or a
        // platform-level error) rather than JSON — try to read it as JSON
        // first for a real error message, but don't let a parse failure
        // on non-JSON content mask what actually went wrong.
        let message = `Checkout failed (${res.status}).`;
        try {
          const data = await res.json();
          if (data.error) message = data.error;
        } catch {
          // response wasn't JSON at all — the generic status-based message above stands
        }
        throw new Error(message);
      }

      const data = await res.json();
      window.location.href = data.authorizationUrl; // send them to Paystack's hosted checkout
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setLoading(false);
    }
  }

  return (
    <>
      {error && <p className="text-coral text-sm mb-3 text-center">{error}</p>}
      <button
        onClick={handleSubscribe}
        disabled={loading}
        className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60"
      >
        {loading ? "Redirecting to checkout..." : "Subscribe with Paystack"}
      </button>
    </>
  );
}
