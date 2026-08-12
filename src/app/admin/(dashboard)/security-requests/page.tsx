import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import SecurityRequestRow from "./SecurityRequestRow";
import AnnouncementRequestRow from "./AnnouncementRequestRow";
import CampaignApprovalRow from "./CampaignApprovalRow";
import BannedIpRow from "./BannedIpRow";

export default async function SecurityRequestsPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return <ClientRedirect to="/admin" />;

  // Sequential, not Promise.all — same connection-pool-exhaustion pattern
  // already fixed elsewhere in the admin panel.
  const requests = await prisma.securityActionRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } });
  const announcementRequests = await prisma.announcementRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } });
  const pendingCampaigns = await prisma.campaign.findMany({ where: { status: "PENDING_APPROVAL" }, orderBy: { createdAt: "asc" } });
  const bannedIps = await prisma.bannedIp.findMany({ where: { expiresAt: { gt: new Date() } }, orderBy: { bannedAt: "desc" } });

  const userIds = requests.map((r) => r.targetUserId);
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
  const userMap = new Map(users.map((u) => [u.id, u]));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Security action requests</h2>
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

      <h2 className="font-display text-2xl text-ink font-semibold mb-1 mt-10">Pending broadcasts</h2>
      <p className="text-sm text-ink/65 mb-6">
        Announcements and campaign sends requested by Staff/Manager — messaging every user is gated the same way as suspend/force-reset.
      </p>

      {announcementRequests.length === 0 && pendingCampaigns.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing pending review.</div>
      )}

      <div className="space-y-3">
        {announcementRequests.map((r) => (
          <AnnouncementRequestRow
            key={r.id}
            id={r.id}
            message={r.message}
            requestedByName={r.requestedByName}
            createdAt={r.createdAt.toISOString()}
          />
        ))}
        {pendingCampaigns.map((c) => (
          <CampaignApprovalRow
            key={c.id}
            id={c.id}
            title={c.title}
            message={c.message}
            audience={c.audience}
            requestedByName={c.requestedByName}
          />
        ))}
      </div>

      <h2 className="font-display text-2xl text-ink font-semibold mb-1 mt-10">Banned IPs</h2>
      <p className="text-sm text-ink/65 mb-6">
        Auto-banned after repeated failed logins (fail2ban-style — see src/lib/ip-ban.ts). Lift a ban early if it caught a shared/office network by mistake.
      </p>

      {bannedIps.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No active bans.</div>
      )}

      <div className="space-y-3">
        {bannedIps.map((b) => (
          <BannedIpRow key={b.id} ip={b.ip} reason={b.reason} bannedAt={b.bannedAt.toISOString()} expiresAt={b.expiresAt.toISOString()} />
        ))}
      </div>
    </div>
  );
}
