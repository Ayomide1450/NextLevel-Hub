"use client";
import { useState, useEffect, useRef } from "react";
import { FileText, Upload } from "lucide-react";

type DocRequest = { id: string; label: string; status: string; fileUrl: string | null; createdAt: string };

// Shared between the candidate's application detail page (viewerRole
// "CANDIDATE" — can upload against a REQUESTED row) and the recruiter's
// applicant card (viewerRole "RECRUITER" — read-only, can view what's been
// uploaded) — same DocumentRequest rows, different allowed actions.
export default function DocumentRequestsList({ applicationId, viewerRole }: { applicationId: string; viewerRole: "CANDIDATE" | "RECRUITER" }) {
  const [requests, setRequests] = useState<DocRequest[] | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  function load() {
    fetch(`/api/applications/${applicationId}/document-requests`)
      .then((res) => (res.ok ? res.json() : { documentRequests: [] }))
      .then((data) => setRequests(data.documentRequests || []))
      .catch(() => setRequests([]));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId]);

  async function handleUpload(requestId: string, file: File) {
    setUploadingId(requestId);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/applications/${applicationId}/document-request/${requestId}/upload`, { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Upload failed.");
        return;
      }
      load();
    } catch {
      setError("Couldn't reach the server — check your connection and try again.");
    } finally {
      setUploadingId(null);
    }
  }

  async function handleView(requestId: string) {
    const res = await fetch(`/api/applications/${applicationId}/document-request/${requestId}/download`);
    const data = await res.json().catch(() => ({}));
    if (data.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    else alert("Couldn't get a link to this file — please try again.");
  }

  if (!requests) return <p className="text-xs text-ink/40">Loading...</p>;
  if (requests.length === 0) return <p className="text-xs text-ink/40">No documents requested.</p>;

  return (
    <div className="space-y-2.5">
      {error && <p className="text-[11px] text-coral">{error}</p>}
      {requests.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-2 bg-muted rounded-lg px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText size={14} className="text-ink/40 flex-shrink-0" />
            <span className="text-xs font-medium text-ink truncate">{r.label}</span>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {r.status === "UPLOADED" ? (
              <button onClick={() => handleView(r.id)} className="text-[11px] font-semibold text-teal">View file</button>
            ) : viewerRole === "CANDIDATE" ? (
              <>
                <input
                  ref={(el) => { fileInputRefs.current[r.id] = el; }}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleUpload(r.id, file);
                  }}
                />
                <button
                  onClick={() => fileInputRefs.current[r.id]?.click()}
                  disabled={uploadingId === r.id}
                  className="flex items-center gap-1 text-[11px] font-semibold text-gold-deep disabled:opacity-50"
                >
                  <Upload size={11} /> {uploadingId === r.id ? "Uploading..." : "Upload"}
                </button>
              </>
            ) : (
              <span className="text-[11px] font-semibold text-ink/40">Awaiting upload</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
