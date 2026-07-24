/**
 * The single source of truth for Premium pricing — every page and every
 * payment route imports from here. This file exists specifically because
 * the price had drifted into three disconnected hardcoded values across
 * the pricing page, billing page, and actual payment route before this.
 */
export type PremiumTier = "MONTHLY" | "QUARTERLY" | "YEARLY";

export const PREMIUM_TIERS: Record<PremiumTier, { label: string; priceKobo: number; priceUsdCents: number; durationDays: number; savingsLabel?: string }> = {
  MONTHLY: {
    label: "Monthly",
    priceKobo: 200_000, // ₦2,000
    priceUsdCents: 500, // $5 — a separate, deliberately international price point for crypto/USD payers, not a currency-converted version of the naira price
    durationDays: 30,
  },
  QUARTERLY: {
    label: "Quarterly",
    priceKobo: 500_000, // ₦5,000 (₦1,667/mo effective — 16.7% off monthly)
    priceUsdCents: 1300, // $13 (~16.7% off $5 x 3)
    durationDays: 90,
    savingsLabel: "Save ~17%",
  },
  YEARLY: {
    label: "Yearly",
    priceKobo: 1_800_000, // ₦18,000 (₦1,500/mo effective — exactly 25% off monthly)
    priceUsdCents: 4500, // $45 (25% off $5 x 12)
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
