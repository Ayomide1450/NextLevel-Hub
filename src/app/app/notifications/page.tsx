import { Bell, Clock, FileCheck, Sparkles } from "lucide-react";

const notifications = [
  { icon: Clock, title: "Google UX Internship closes in 4 days", time: "2h ago", unread: true },
  { icon: Sparkles, title: "3 new opportunities match your profile", time: "5h ago", unread: true },
  { icon: FileCheck, title: "Your resume analysis is ready — score 91", time: "1d ago", unread: false },
  { icon: Bell, title: "Mastercard Foundation moved you to Interview stage", time: "2d ago", unread: false },
];

export default function NotificationsPage() {
  return (
    <div className="max-w-[640px]">
      <div className="flex justify-between items-center mb-6">
        <h2 className="font-display text-2xl text-ink font-semibold">Notifications</h2>
        <button className="font-mono text-xs text-teal font-semibold">Mark all read</button>
      </div>
      <div className="bg-white border border-line rounded-2xl overflow-hidden">
        {notifications.map((n, i) => (
          <div key={n.title} className={`flex gap-3.5 px-5 py-4 ${i < notifications.length - 1 ? "border-b border-line" : ""} ${n.unread ? "bg-gold/5" : ""}`}>
            <span className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
              <n.icon size={16} className="text-ink" />
            </span>
            <div className="flex-1">
              <div className="text-sm font-medium text-ink">{n.title}</div>
              <div className="text-xs text-ink/50 font-mono mt-1">{n.time}</div>
            </div>
            {n.unread && <span className="w-2 h-2 rounded-full bg-coral flex-shrink-0 mt-1.5" />}
          </div>
        ))}
      </div>
    </div>
  );
}
