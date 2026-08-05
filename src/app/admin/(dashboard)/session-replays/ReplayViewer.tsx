"use client";
import { useState } from "react";
import { PlayCircle, X, Loader2 } from "lucide-react";
import ReplayPlayer from "@/components/admin/ReplayPlayer";

export default function ReplayViewer({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState<unknown[] | null>(null);
  const [error, setError] = useState("");

  async function handleOpen() {
    setOpen(true);
    if (events) return; // already fetched
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/session-replays/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't load this replay — please try again.");
      setEvents(data.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load this replay — please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button onClick={handleOpen} className="flex items-center gap-1.5 text-xs font-semibold text-teal hover:text-teal-light">
        <PlayCircle size={14} /> Play
      </button>
      {open && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-2xl p-5 max-w-3xl w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-display text-lg font-semibold text-ink">Session replay</h3>
              <button onClick={() => setOpen(false)} className="text-ink/40 hover:text-ink"><X size={18} /></button>
            </div>
            {loading && (
              <div className="flex items-center justify-center h-[440px] text-ink/40">
                <Loader2 size={20} className="animate-spin" />
              </div>
            )}
            {error && <p className="text-coral text-sm py-4">{error}</p>}
            {events && <ReplayPlayer events={events} />}
          </div>
        </div>
      )}
    </>
  );
}
