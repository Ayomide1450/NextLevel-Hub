import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import { PaymentStatus } from "@prisma/client";
import { formatDateTime } from "@/lib/format";
import { titleCase } from "@/lib/format-enum";
import { PREMIUM_TIERS, type PremiumTier } from "@/lib/pricing";
import Pagination from "@/components/ui/Pagination";
import PaymentsToolbar from "./PaymentsToolbar";

const PAGE_SIZE = 25;

const STATUS_STYLE: Record<string, string> = {
  SUCCESS: "bg-teal/15 text-teal",
  PENDING: "bg-gold/15 text-gold-deep",
  FAILED: "bg-coral/15 text-coral",
};

// Brand names, not plain enum words — titleCase() would render NOWPayments
// as "Nowpayments", so these get their own explicit map instead.
const PROVIDER_LABEL: Record<string, string> = {
  PAYSTACK: "Paystack",
  NOWPAYMENTS: "NOWPayments",
};

function formatAmount(amountKobo: number, provider: string) {
  // Paystack amounts are NGN x100; NOWPayments is USD cents x100 — see
  // the Payment model's comment in schema.prisma for why both share one
  // integer column.
  const amount = (amountKobo / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return provider === "PAYSTACK" ? `₦${amount}` : `$${amount}`;
}

export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; provider?: string; page?: string }>;
}) {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { q, status, provider, page } = await searchParams;
  const currentPage = Math.max(1, parseInt(page || "1", 10) || 1);
  // A stale/bookmarked/hand-edited ?status= value would otherwise throw an
  // uncaught Prisma validation error and crash the whole page render.
  const statusFilter = status && Object.values(PaymentStatus).includes(status as PaymentStatus) ? (status as PaymentStatus) : undefined;

  const where = {
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(provider ? { provider } : {}),
    ...(q
      ? {
          OR: [
            { reference: { contains: q, mode: "insensitive" as const } },
            { user: { email: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const [payments, total, pendingOverTenMin] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { user: { select: { email: true, name: true } } },
    }),
    prisma.payment.count({ where }),
    prisma.payment.count({ where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - 10 * 60 * 1000) } } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Payments</h2>
      <p className="text-sm text-ink/65 mb-6">
        Every payment attempt across all providers — this is the log to check first whenever a user says they
        paid but weren&apos;t upgraded.{" "}
        {pendingOverTenMin > 0 && (
          <span className="text-coral font-semibold">
            {pendingOverTenMin} payment{pendingOverTenMin === 1 ? "" : "s"} {pendingOverTenMin === 1 ? "has" : "have"}{" "}
            been stuck at Pending for over 10 minutes. This re-checks automatically the moment that user loads their
            dashboard or upgrade page, plus once a day for anyone who doesn&apos;t — or you can look one up below in
            the meantime.
          </span>
        )}
      </p>

      <PaymentsToolbar />

      {payments.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40 mt-4">
          {q || status || provider ? "No payments match your filters." : "No payments yet."}
        </div>
      )}

      <div className="bg-white border border-line rounded-2xl overflow-hidden mt-4">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink/50">
              <th className="px-4 py-3 font-semibold">User</th>
              <th className="px-4 py-3 font-semibold">Provider</th>
              <th className="px-4 py-3 font-semibold">Tier</th>
              <th className="px-4 py-3 font-semibold">Amount</th>
              <th className="px-4 py-3 font-semibold">Reference</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Created</th>
              <th className="px-4 py-3 font-semibold">Verified</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-none">
                <td className="px-4 py-3">
                  <div className="font-medium text-ink">{p.user.name || "—"}</div>
                  <div className="text-xs text-ink/50">{p.user.email}</div>
                </td>
                <td className="px-4 py-3 text-ink/70">{PROVIDER_LABEL[p.provider] ?? p.provider}</td>
                <td className="px-4 py-3 text-ink/70">{PREMIUM_TIERS[p.tier as PremiumTier]?.label ?? p.tier}</td>
                <td className="px-4 py-3 font-mono text-ink">{formatAmount(p.amountKobo, p.provider)}</td>
                <td className="px-4 py-3 font-mono text-xs text-ink/50">{p.reference}</td>
                <td className="px-4 py-3">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS_STYLE[p.status] || ""}`}>
                    {titleCase(p.status)}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-ink/50">{formatDateTime(p.createdAt)}</td>
                <td className="px-4 py-3 text-xs text-ink/50">{p.verifiedAt ? formatDateTime(p.verifiedAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} />
    </div>
  );
}
