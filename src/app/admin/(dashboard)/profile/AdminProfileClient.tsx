"use client";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { UserRound, UploadCloud, Pencil, Check, X } from "lucide-react";
import { ROLE_DOT, type AdminRole } from "@/lib/admin-roles";

const ROLE_LABEL: Record<AdminRole, string> = {
  STAFF: "Staff",
  MANAGER: "Manager",
  MASTER: "Master Admin",
  WEB_MASTER: "Web Master",
};

export default function AdminProfileClient({
  name,
  role,
  initialImage,
  initialDisplayName,
}: {
  name: string;
  role: AdminRole;
  initialImage: string | null;
  initialDisplayName: string | null;
}) {
  const router = useRouter();
  const [image, setImage] = useState(initialImage);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(initialDisplayName ?? "");
  const [editingDisplayName, setEditingDisplayName] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState(initialDisplayName ?? "");
  const [savingDisplayName, setSavingDisplayName] = useState(false);

  async function handleFile(file: File) {
    setError("");
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/profile/avatar", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't upload this photo — please try again.");
      setImage(data.url);
      router.refresh(); // re-runs the layout's getVerifiedAdmin() so the panel-wide photo gate clears
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload this photo — please try again.");
    } finally {
      setUploading(false);
    }
  }

  async function saveDisplayName() {
    setSavingDisplayName(true);
    try {
      const res = await fetch("/api/admin/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayNameDraft }),
      });
      const data = await res.json();
      if (res.ok) {
        setDisplayName(data.displayName ?? "");
        setEditingDisplayName(false);
        router.refresh(); // so chat/sidebar pick up the new name on next render
      }
    } finally {
      setSavingDisplayName(false);
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 max-w-md">
      <div className="flex items-center gap-5 mb-5">
        <div className="w-20 h-20 rounded-full bg-muted border border-line-2 overflow-hidden flex items-center justify-center shrink-0">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt={name} className="w-full h-full object-cover" />
          ) : (
            <UserRound size={32} className="text-ink/30" />
          )}
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-ink truncate">{name}</div>

          {editingDisplayName ? (
            <div className="flex items-center gap-1.5 mt-1">
              <input
                value={displayNameDraft}
                onChange={(e) => setDisplayNameDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && saveDisplayName()}
                placeholder="What should we call you?"
                maxLength={40}
                autoFocus
                className="text-xs border border-line-2 rounded-md px-2 py-1 w-36"
              />
              <button onClick={saveDisplayName} disabled={savingDisplayName} className="text-teal shrink-0">
                <Check size={14} />
              </button>
              <button
                onClick={() => {
                  setDisplayNameDraft(displayName);
                  setEditingDisplayName(false);
                }}
                className="text-ink/40 shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setEditingDisplayName(true)}
              className="flex items-center gap-1 text-xs text-ink/50 hover:text-ink mt-0.5"
            >
              Display Name: {displayName || <span className="italic text-ink/35">not set</span>}
              <Pencil size={11} className="shrink-0" />
            </button>
          )}

          <div className="flex items-center gap-1.5 mt-1">
            <span className={`w-2 h-2 rounded-full shrink-0 ${ROLE_DOT[role]}`} />
            <span className="text-xs text-ink/50">{ROLE_LABEL[role]}</span>
          </div>
        </div>
      </div>

      {!image && (
        <p className="text-xs text-coral mb-3">
          You need a profile photo to continue using the admin panel.
        </p>
      )}
      {error && <p className="text-xs text-coral mb-3">{error}</p>}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
          e.target.value = "";
        }}
      />
      <button
        onClick={() => fileInputRef.current?.click()}
        disabled={uploading}
        className="flex items-center gap-2 bg-ink text-white text-sm font-semibold px-4 py-2.5 rounded-lg disabled:opacity-60"
      >
        <UploadCloud size={16} />
        {uploading ? "Uploading..." : image ? "Change photo" : "Upload photo"}
      </button>
      <p className="text-[11px] text-ink/40 mt-2">JPG, PNG, or WEBP. 3MB max.</p>
    </div>
  );
}
