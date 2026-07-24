import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Check, Sparkles } from "lucide-react";
import SubscribeButton from "./SubscribeButton";

const FEATURES = [
  "Unlimited AI Coach messages",
  "Unlimited Resume Studio analyses",
  "Unlimited AI cover letter generation",
  "Priority support",
];

export default async function UpgradePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/app/upgrade");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, premiumUntil: true },
  });
  const isPremium = user?.role === "PREMIUM" || (user?.premiumUntil && user.premiumUntil > new Date());

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-2 text-gold mb-2">
        <Sparkles size={18} />
        <span className="font-mono text-xs uppercase tracking-wide font-semibold">Premium</span>
      </div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-2">
        {isPremium ? "You're on Premium" : "Go unlimited"}
      </h2>
      <p className="text-ink/65 text-sm mb-8">
        {isPremium
          ? user?.premiumUntil
            ? `Active until ${user.premiumUntil.toLocaleDateString()}.`
            : "Every AI feature on NextLevel Hub is unlimited on your account."
          : "Remove the daily limits on AI Coach, Resume Studio, and cover letter generation."}
      </p>

      {!isPremium && (
        <div className="bg-white border border-line rounded-2xl p-8 mb-6">
          <ul className="space-y-3 mb-8">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-center gap-3 text-sm text-ink">
                <Check size={16} className="text-teal shrink-0" />
                {f}
              </li>
            ))}
          </ul>
          <SubscribeButton />
          <p className="text-xs text-ink/40 mt-3 text-center">
            Secure checkout via Paystack. This is a one-time charge for the period you pick — not an auto-renewing subscription.
          </p>
        </div>
      )}
    </div>
  );
}
