import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { formatDateTime } from "@/lib/format";
import StatCard from "@/components/ui/StatCard";

// Why this page exists.
//
// EmailLog has recorded every send for a long time, but nothing rendered it:
// the only readers were listDeliveriesForCandidate (one candidate, on the
// recruiter's report page) and a human with Prisma Studio open against
// production. So when a recruiter reported "Reminded 0 candidates. 11 didn't
// send", there was no screen anybody could open to find out why — which is
// the actual reason that bug took a support conversation to diagnose rather
// than a glance.
//
// Deliberately read-only. There is no resend button here: resending belongs
// to the feature that owns the email (the recruiter's Resend action knows to
// rotate the invite code; this page does not), and an admin re-firing an
// arbitrary logged email would bypass that.

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 200;

/** Narrow set of filters, matching the questions this page gets opened to answer. */
const FILTERS = [
  { key: "", label: "All" },
  { key: "failed", label: "Failed to send" },
  { key: "bounced", label: "Bounced or complained" },
  { key: "unconfirmed", label: "Not confirmed" },
] as const;

function whereForFilter(filter: string) {
  if (filter === "failed") return { status: "FAILED" };
  if (filter === "bounced") return { deliveryStatus: { in: ["BOUNCED", "COMPLAINED"] } };
  // "Not confirmed" is the honest framing of a null deliveryStatus: either no
  // webhook has arrived yet or webhooks aren't wired up for that provider.
  // Scoped to accepted sends, since a FAILED row was never going to get one.
  if (filter === "unconfirmed") return { status: "SENT", deliveryStatus: null };
  return {};
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === "SENT"
      ? "bg-teal/10 text-teal"
      : status === "FAILED"
        ? "bg-coral/15 text-coral"
        : "bg-ink/10 text-ink/70";
  return <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${tone}`}>{status}</span>;
}

/**
 * The provider's verdict. Null renders as "Not confirmed", never as a
 * failure — see EmailLog.deliveryStatus in schema.prisma. A recruiter who
 * reads "not delivered" chases someone who already has the email.
 */
function DeliveryPill({ status, detail }: { status: string | null; detail: string | null }) {
  if (!status) {
    return <span className="text-[11px] text-ink/40" title="No provider webhook has arrived for this message.">Not confirmed</span>;
  }
  const tone =
    status === "DELIVERED"
      ? "bg-teal/10 text-teal"
      : status === "BOUNCED" || status === "COMPLAINED"
        ? "bg-coral/15 text-coral"
        : "bg-amber-500/15 text-amber-700";
  return (
    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${tone}`} title={detail ?? undefined}>
      {status}
    </span>
  );
}

export default async function EmailLogPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; q?: string }>;
}) {
  // MANAGER+, same rank as Operations: these rows carry recipient addresses
  // and subject lines, which is candidate and customer personal data.
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const { filter = "", q = "" } = await searchParams;
  const search = q.trim();
  const since = new Date(Date.now() - 30 * DAY_MS);

  const where = {
    createdAt: { gte: since },
    ...whereForFilter(filter),
    ...(search ? { recipient: { contains: search, mode: "insensitive" as const } } : {}),
  };

  const [logs, totals] = await Promise.all([
    prisma.emailLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      select: {
        id: true,
        emailType: true,
        recipient: true,
        subject: true,
        provider: true,
        status: true,
        errorType: true,
        createdAt: true,
        deliveryStatus: true,
        deliveryStatusAt: true,
        deliveryDetail: true,
      },
    }),
    // Counted over the same 30-day window but ignoring the filter, so the
    // strip stays a stable summary rather than changing meaning per tab.
    prisma.emailLog.groupBy({
      by: ["status"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);

  const countFor = (status: string) =>
    totals.find((t) => t.status === status)?._count._all ?? 0;
  const bounced = await prisma.emailLog.count({
    where: { createdAt: { gte: since }, deliveryStatus: { in: ["BOUNCED", "COMPLAINED"] } },
  });

  return (
    <div className="max-w-6xl">
      <h1 className="font-display text-2xl text-ink font-semibold mb-1">Email Log</h1>
      <p className="text-ink/65 text-sm mb-6 max-w-2xl">
        Every email the app tried to send in the last 30 days, and what the provider said happened to
        it afterwards. <strong>Not confirmed</strong> means no delivery webhook has arrived &mdash; it
        does not mean the email failed.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard label="Accepted" value={String(countFor("SENT"))} />
        <StatCard label="Failed to send" value={String(countFor("FAILED"))} />
        <StatCard label="Bounced / complained" value={String(bounced)} />
        <StatCard label="Still pending" value={String(countFor("PENDING"))} />
      </div>

      <div className="flex items-center gap-2 flex-wrap mb-4">
        {FILTERS.map((f) => (
          <a
            key={f.key}
            href={`/admin/email-log${f.key ? `?filter=${f.key}` : ""}${search ? `${f.key ? "&" : "?"}q=${encodeURIComponent(search)}` : ""}`}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
              filter === f.key ? "bg-ink text-white border-ink" : "border-line-2 text-ink/70"
            }`}
          >
            {f.label}
          </a>
        ))}
        <form action="/admin/email-log" className="ml-auto flex items-center gap-2">
          {filter ? <input type="hidden" name="filter" value={filter} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={search}
            placeholder="Search by recipient…"
            className="border-[1.5px] border-line-2 rounded-xl px-3 py-1.5 text-sm w-56"
          />
          <button type="submit" className="px-3 py-1.5 rounded-xl bg-ink text-white text-xs font-semibold">
            Search
          </button>
        </form>
      </div>

      {logs.length === 0 ? (
        <p className="text-sm text-ink/55 py-10 text-center border border-line-2 rounded-2xl">
          Nothing matches that.
        </p>
      ) : (
        <div className="overflow-x-auto border border-line-2 rounded-2xl">
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-ink/[0.03] text-ink/60 text-[11px] uppercase tracking-wide">
              <tr>
                <th className="text-left font-semibold px-4 py-3">When</th>
                <th className="text-left font-semibold px-4 py-3">Recipient</th>
                <th className="text-left font-semibold px-4 py-3">Type</th>
                <th className="text-left font-semibold px-4 py-3">Accepted?</th>
                <th className="text-left font-semibold px-4 py-3">Provider said</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} className="border-t border-line-2 align-top">
                  <td className="px-4 py-3 text-ink/70 whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className="text-ink">{log.recipient}</span>
                    {log.subject ? (
                      <span className="block text-[11px] text-ink/50 mt-0.5">{log.subject}</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-ink/70">
                    <span className="block">{log.emailType}</span>
                    <span className="block text-[11px] text-ink/40 mt-0.5">{log.provider}</span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={log.status} />
                    {log.errorType ? (
                      <span className="block text-[11px] text-coral mt-1">{log.errorType}</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <DeliveryPill status={log.deliveryStatus} detail={log.deliveryDetail} />
                    {log.deliveryStatusAt ? (
                      <span className="block text-[11px] text-ink/40 mt-1">
                        {formatDateTime(log.deliveryStatusAt)}
                      </span>
                    ) : null}
                    {log.deliveryDetail ? (
                      <span className="block text-[11px] text-ink/50 mt-0.5">{log.deliveryDetail}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {logs.length === PAGE_SIZE ? (
        <p className="text-[11px] text-ink/45 mt-3">
          Showing the most recent {PAGE_SIZE}. Narrow it with a recipient search.
        </p>
      ) : null}
    </div>
  );
}
