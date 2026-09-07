import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import AdminProfileClient from "./AdminProfileClient";
import TrustDeviceInviteCard from "./TrustDeviceInviteCard";
import ChangePasswordCard from "./ChangePasswordCard";

export default async function AdminProfilePage() {
  const admin = await getVerifiedAdmin();
  if (!admin) return <ClientRedirect to="/admin/login" />;

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Your profile</h2>
      <p className="text-sm text-ink/65 mb-6">
        A profile photo is now required for every admin account — it appears in the team chat and next to your
        actions in the audit log.
      </p>
      <AdminProfileClient name={admin.name} role={admin.role} initialImage={admin.image} initialDisplayName={admin.displayName} />
      <TrustDeviceInviteCard />
      <ChangePasswordCard />
    </div>
  );
}
