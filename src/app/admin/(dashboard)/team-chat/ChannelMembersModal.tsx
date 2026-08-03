"use client";
import { useState, useEffect } from "react";
import { X } from "lucide-react";

type Member = { adminId: string; adminName: string; role: string; joinedAt: string };

export default function ChannelMembersModal({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/admin/channels/${channelId}/members`)
      .then((res) => res.json())
      .then((data) => setMembers(data.members ?? []))
      .finally(() => setLoading(false));
  }, [channelId]);

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm max-h-[70vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line px-4 py-3 flex items-center justify-between shrink-0">
          <h4 className="font-semibold text-sm text-ink">Members</h4>
          <button onClick={onClose} className="text-ink/50 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto p-2">
          {loading && <p className="text-xs text-ink/40 px-2 py-2">Loading...</p>}
          {!loading && members.length === 0 && <p className="text-xs text-ink/40 px-2 py-2">No members found — this is likely a rank-gated built-in channel.</p>}
          {members.map((m) => (
            <div key={m.adminId} className="flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-muted">
              <span className="text-sm text-ink">{m.adminName}</span>
              {m.role === "OWNER" && <span className="text-[10px] font-semibold text-gold uppercase">Owner</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
