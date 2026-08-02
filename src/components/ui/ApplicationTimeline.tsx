"use client";
import { useState, useEffect } from "react";
import { Clock } from "lucide-react";

type EventItem = { id: string; type: string; actorType: string; actorName: string | null; message: string; createdAt: string };

const TYPE_DOT: Record<string, string> = {
  CREATED: "bg-ink",
  STATUS_CHANGED: "bg-gold",
  MESSAGE: "bg-teal",
  INTERVIEW_SCHEDULED: "bg-teal",
  SCREENING_REQUESTED: "bg-gold",
  SCREENING_COMPLETED: "bg-teal",
  TAG_ADDED: "bg-ink/40",
  TAG_REMOVED: "bg-ink/40",
  VIEWED: "bg-ink/30",
};

// Shared between the candidate's application detail page and the
// recruiter's expanded applicant card — same underlying ApplicationEvent
// rows, same "what happened and when" view for both sides of one
// application, just embedded in two different surrounding layouts.
export default function ApplicationTimeline({ applicationId }: { applicationId: string }) {
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch(`/api/applications/${applicationId}/events`)
      .then((res) => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((data) => setEvents(data.events || []))
      .catch(() => setError(true));
  }, [applicationId]);

  if (error) return <p className="text-xs text-coral">Couldn&apos;t load the activity history.</p>;
  if (!events) return <p className="text-xs text-ink/40">Loading activity...</p>;
  if (events.length === 0) return <p className="text-xs text-ink/40">No activity yet.</p>;

  return (
    <div className="space-y-3">
      {events.map((e, i) => (
        <div key={e.id} className="flex gap-2.5">
          <div className="flex flex-col items-center pt-1">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${TYPE_DOT[e.type] || "bg-ink/30"}`} />
            {i < events.length - 1 && <span className="w-px flex-1 bg-line mt-1" />}
          </div>
          <div className="pb-3 min-w-0">
            <p className="text-xs text-ink/80">{e.message}</p>
            <p className="flex items-center gap-1 text-[10.5px] text-ink/40 mt-0.5">
              <Clock size={10} /> {new Date(e.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
