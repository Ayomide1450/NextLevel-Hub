import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";

export default async function RecruiterDashboardPage() {
  const session = await auth();
  const [total, pending, published] = session?.user?.id
    ? await Promise.all([
        prisma.opportunity.count({ where: { submittedBy: session.user.id } }),
        prisma.opportunity.count({ where: { submittedBy: session.user.id, status: "PENDING" } }),
        prisma.opportunity.count({ where: { submittedBy: session.user.id, status: "PUBLISHED" } }),
      ])
    : [0, 0, 0];

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Welcome back</h2>
      <p className="text-sm text-ink/60 mb-6">Here&apos;s how your listings are doing.</p>

      <div className="grid grid-cols-3 gap-4 mb-8">
        {[
          ["Total listings", total],
          ["Awaiting review", pending],
          ["Live", published],
        ].map(([label, value]) => (
          <div key={label as string} className="bg-white border border-line rounded-2xl p-5">
            <div className="font-mono text-[11px] uppercase text-ink/50">{label}</div>
            <div className="text-2xl font-semibold text-ink mt-1">{value}</div>
          </div>
        ))}
      </div>

      <Link href="/recruiter/post-job" className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl inline-block">
        + Post a job
      </Link>
    </div>
  );
}
