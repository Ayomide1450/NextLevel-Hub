import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import SecurityRequestRow from "./SecurityRequestRow";

export default async function SecurityRequestsPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) redirect("/admin");

  const requests = await prisma.securityActionRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
  });

  const userIds = requests.map((r) => r.targetUserId);
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
  const userMap = new Map(users.map((u) => [u.id, u]));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Security Action Requests</h2>
      <p className="text-sm text-ink/65 mb-6">
        Suspend, force-reset, and logout-everywhere requests from Staff/Manager — these don&apos;t take effect until approved here.
      </p>

      {requests.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing pending review.</div>
      )}

      <div className="space-y-3">
        {requests.map((r) => (
          <SecurityRequestRow
            key={r.id}
            id={r.id}
            action={r.action}
            reason={r.reason}
            requestedByName={r.requestedByName}
            createdAt={r.createdAt.toISOString()}
            targetName={userMap.get(r.targetUserId)?.name || "Unknown"}
            targetEmail={userMap.get(r.targetUserId)?.email || "Unknown"}
          />
        ))}
      </div>
    </div>
  );
}
