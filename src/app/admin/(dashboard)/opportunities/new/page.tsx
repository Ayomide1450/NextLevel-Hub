import ClientRedirect from "@/components/ClientRedirect";
import { getVerifiedAdmin } from "@/lib/admin-session";
import OpportunityForm from "@/components/ui/OpportunityForm";

export default async function AdminCreateOpportunityPage() {
  // Re-verify against the DB, not just middleware's JWT-level check — a
  // stale session for a removed/demoted admin shouldn't retain read access.
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return <ClientRedirect to="/admin" />;

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">New opportunity</h2>
      <OpportunityForm />
    </div>
  );
}
