"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";

export default function VerificationRow({
  id, name, email, company, docUrl, natureOfBusiness, businessAddress, cacNumber, tin, companyWebsite, companySocialUrl, submitterRole,
}: {
  id: string; name: string; email: string; company: string; docUrl: string | null;
  natureOfBusiness: string | null; businessAddress: string | null; cacNumber: string | null; tin: string | null;
  companyWebsite: string | null; companySocialUrl: string | null; submitterRole: string | null;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handle(decision: "approve" | "reject") {
    setLoading(true);
    const res = await fetch(`/api/admin/company-verifications/${id}/${decision}`, { method: "POST" });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Couldn't complete that action — please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex justify-between items-start gap-4 flex-wrap">
        <div>
          <h3 className="font-semibold text-ink text-sm">{company}</h3>
          <p className="text-xs text-ink/50">{name} · {email}{submitterRole ? ` · ${submitterRole}` : ""}</p>

          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 mt-3 text-xs text-ink/65">
            {natureOfBusiness && <div><span className="text-ink/40">Nature of business:</span> {natureOfBusiness}</div>}
            {businessAddress && <div><span className="text-ink/40">Address:</span> {businessAddress}</div>}
            {cacNumber && <div><span className="text-ink/40">CAC number:</span> {cacNumber}</div>}
            {tin && <div><span className="text-ink/40">TIN:</span> {tin}</div>}
            {companyWebsite && (
              <div>
                <span className="text-ink/40">Website:</span> <a href={companyWebsite} target="_blank" rel="noreferrer" className="text-teal">{companyWebsite}</a>
              </div>
            )}
            {companySocialUrl && (
              <div>
                <span className="text-ink/40">Social:</span> <a href={companySocialUrl} target="_blank" rel="noreferrer" className="text-teal">{companySocialUrl}</a>
              </div>
            )}
          </div>

          {docUrl ? (
            <a href={docUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mt-3">
              <FileText size={13} /> View CAC document
            </a>
          ) : (
            <p className="text-xs text-coral mt-3">Document link unavailable.</p>
          )}
        </div>
        <div className="flex gap-2">
          <button onClick={() => handle("approve")} disabled={loading} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Approve
          </button>
          <button onClick={() => handle("reject")} disabled={loading} className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}
