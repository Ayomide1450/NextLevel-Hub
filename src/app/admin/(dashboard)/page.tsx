import { prisma } from "@/lib/prisma";

export default async function AdminOverviewPage() {
  const [userCount, opportunityCount, applicationCount, premiumCount] = await Promise.all([
    prisma.user.count(),
    prisma.opportunity.count(),
    prisma.application.count(),
    prisma.user.count({ where: { role: "PREMIUM" } }),
  ]);

  const cards = [
    { label: "Total users", value: userCount },
    { label: "Premium users", value: premiumCount },
    { label: "Opportunities", value: opportunityCount },
    { label: "Applications tracked", value: applicationCount },
  ];

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Overview</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="bg-white border border-line rounded-2xl p-5">
            <div className="font-mono text-[11px] uppercase tracking-wide text-ink/50">{c.label}</div>
            <div className="font-display text-3xl font-semibold text-ink mt-2">{c.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
