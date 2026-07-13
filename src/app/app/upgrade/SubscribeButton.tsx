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
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't start checkout.");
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
