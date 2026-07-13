import AnnouncementsClient from "./AnnouncementsClient";

export default function AdminAnnouncementsPage() {
  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Announcements</h2>
      <p className="text-sm text-ink/60 mb-6">Broadcast a message to every user immediately.</p>
      <AnnouncementsClient />
    </div>
  );
}
