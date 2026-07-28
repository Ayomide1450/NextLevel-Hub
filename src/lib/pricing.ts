/**
 * The single source of truth for Premium pricing — every page and every
 * payment route imports from here. This file exists specifically because
 * the price had drifted into three disconnected hardcoded values across
 * the pricing page, billing page, and actual payment route before this.
 */
export type PremiumTier = "MONTHLY" | "QUARTERLY" | "YEARLY";

// USD prices are the actual FX-equivalent of the naira price (mid-market
// USD/NGN ~1,380 as of 2026-07-28 — https://www.xe.com/en-us/currencyconverter),
// not a separate international price point — a NOWPayments/crypto payer and
// a Paystack/NGN payer pay the same real amount. Re-derive priceUsdCents
// from priceKobo (÷100 for naira, ÷ FX rate) if the naira price ever
// changes, rather than picking a new round USD number independently.
export const PREMIUM_TIERS: Record<PremiumTier, { label: string; priceKobo: number; priceUsdCents: number; durationDays: number; savingsLabel?: string }> = {
  MONTHLY: {
    label: "Monthly",
    priceKobo: 500_000, // ₦5,000
    priceUsdCents: 360, // $3.60 (₦5,000 / ~1,380)
    durationDays: 30,
  },
  QUARTERLY: {
    label: "Quarterly",
    priceKobo: 1_250_000, // ₦12,500 (₦4,167/mo effective — 16.7% off monthly)
    priceUsdCents: 900, // $9.00 (16.7% off $3.60 x 3)
    durationDays: 90,
    savingsLabel: "Save ~17%",
  },
  YEARLY: {
    label: "Yearly",
    priceKobo: 4_500_000, // ₦45,000 (₦3,750/mo effective — exactly 25% off monthly)
    priceUsdCents: 3240, // $32.40 (25% off $3.60 x 12)
    durationDays: 365,
    savingsLabel: "Save 25%",
  },
};

export function formatNaira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString()}`;
}

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
}
