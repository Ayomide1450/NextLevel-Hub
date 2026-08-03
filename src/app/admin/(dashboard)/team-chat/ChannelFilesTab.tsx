"use client";
import { useState, useEffect } from "react";
import { FileText, Image as ImageIcon, Video, Download } from "lucide-react";
import type { ChannelAttachment } from "./types";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function IconFor({ contentType }: { contentType: string }) {
  if (contentType.startsWith("image/")) return <ImageIcon size={18} className="text-teal shrink-0" />;
  if (contentType.startsWith("video/")) return <Video size={18} className="text-gold shrink-0" />;
  return <FileText size={18} className="text-ink/50 shrink-0" />;
}

export default function ChannelFilesTab({ channelId }: { channelId: string }) {
  const [attachments, setAttachments] = useState<ChannelAttachment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/channels/${channelId}/attachments`)
      .then((res) => res.json())
      .then((data) => setAttachments(data.attachments ?? []))
      .finally(() => setLoading(false));
  }, [channelId]);

  return (
    <div className="flex-1 overflow-y-auto p-4">
      {loading && <p className="text-xs text-ink/40">Loading files...</p>}
      {!loading && attachments.length === 0 && <p className="text-xs text-ink/40">No files shared in this channel yet.</p>}
      <div className="space-y-2">
        {attachments.map((a) => (
          <a
            key={a.id}
            href={a.signedUrl ?? "#"}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 border border-line rounded-xl px-3.5 py-2.5 hover:bg-muted"
          >
            <IconFor contentType={a.contentType} />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink truncate">{a.filename}</p>
              <p className="text-[11px] text-ink/40">
                {formatSize(a.sizeBytes)} · {a.uploadedByName} · {new Date(a.createdAt).toLocaleDateString()}
              </p>
            </div>
            <Download size={15} className="text-ink/40 shrink-0" />
          </a>
        ))}
      </div>
    </div>
  );
}
