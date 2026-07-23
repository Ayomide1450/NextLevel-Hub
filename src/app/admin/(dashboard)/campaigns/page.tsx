import CampaignsClient from "./CampaignsClient";

export default function AdminCampaignsPage() {
  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Campaigns</h2>
      <p className="text-sm text-ink/65 mb-6">Targeted or scheduled outreach, sent as in-app notifications.</p>
      <CampaignsClient />
    </div>
  );
}
