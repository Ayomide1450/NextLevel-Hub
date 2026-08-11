import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import ClientRedirect from "@/components/ClientRedirect";
import DeletionRequestRow from "./DeletionRequestRow";

export default async function DeletionRequestsPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />; // STAFF can't see this page — nothing for them to review

  const items = await prisma.opportunity.findMany({
    where: { status: { in: ["PENDING_DELETION", "RECOMMENDED_DELETION"] } },
    orderBy: { deletionRequestedAt: "desc" },
  });

  // Look up display names for whoever requested/recommended each one.
  const adminIds = Array.from(
    new Set(items.flatMap((i) => [i.deletionRequestedBy, i.deletionRecommendedBy]).filter((x): x is string => !!x))
  );
  const admins = await prisma.adminUser.findMany({ where: { id: { in: adminIds } }, select: { id: true, name: true } });
  const adminNames = Object.fromEntries(admins.map((a) => [a.id, a.name]));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Deletion requests</h2>
      <p className="text-sm text-ink/65 mb-6">
        Three-step approval: Staff requests → Manager recommends → Master approves.
      </p>

      {items.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          Nothing pending review right now.
        </div>
      )}

      <div className="space-y-3">
        {items.map((item) => (
          <DeletionRequestRow
            key={item.id}
            item={{
              id: item.id,
              title: item.title,
              organization: item.organization,
              status: item.status,
              requestedByName: item.deletionRequestedBy ? adminNames[item.deletionRequestedBy] ?? "Unknown" : null,
              requestedAt: item.deletionRequestedAt?.toISOString() ?? null,
              recommendedByName: item.deletionRecommendedBy ? adminNames[item.deletionRecommendedBy] ?? "Unknown" : null,
              recommendedAt: item.deletionRecommendedAt?.toISOString() ?? null,
            }}
            viewerRole={admin.role}
          />
        ))}
      </div>
    </div>
  );
}
