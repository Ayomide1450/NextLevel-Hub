import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getMaintenanceState } from "@/lib/site-config";
import MaintenanceToggle from "./MaintenanceToggle";

export default async function AdminSettingsPage() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return <ClientRedirect to="/admin" />; // only Master Admins can take the whole site down

  const state = await getMaintenanceState();

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Site settings</h2>
      <p className="text-sm text-ink/65 mb-6">Site-wide toggles. Master Admins only.</p>

      <MaintenanceToggle initial={state} />
    </div>
  );
}
