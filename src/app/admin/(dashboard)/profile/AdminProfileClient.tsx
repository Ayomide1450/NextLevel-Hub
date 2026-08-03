"use client";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { UserRound, UploadCloud } from "lucide-react";
import type { AdminRole } from "@/lib/admin-roles";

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
}: {
  name: string;
  role: AdminRole;
  initialImage: string | null;
}) {
  const router = useRouter();
  const [image, setImage] = useState(initialImage);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    setError("");
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/profile/avatar", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed.");
      setImage(data.url);
      router.refresh(); // re-runs the layout's getVerifiedAdmin() so the panel-wide photo gate clears
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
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
        <div>
          <div className="text-sm font-semibold text-ink">{name}</div>
          <div className="text-xs text-ink/50">{ROLE_LABEL[role]}</div>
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
