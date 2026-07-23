"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";

export default function VerificationRow({ id, name, email, company, docUrl }: { id: string; name: string; email: string; company: string; docUrl: string | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handle(decision: "approve" | "reject") {
    setLoading(true);
    await fetch(`/api/admin/company-verifications/${id}/${decision}`, { method: "POST" });
    setLoading(false);
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex justify-between items-start">
        <div>
          <h3 className="font-semibold text-ink text-sm">{company}</h3>
          <p className="text-xs text-ink/50">{name} · {email}</p>
          {docUrl ? (
            <a href={docUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal mt-2">
              <FileText size={13} /> View CAC document
            </a>
          ) : (
            <p className="text-xs text-coral mt-2">Document link unavailable.</p>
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
