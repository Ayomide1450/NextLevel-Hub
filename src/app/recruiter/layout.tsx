// Recruiter shell (Phase 2) — see Document 03 sitemap, RECRUITER zone.
export default function RecruiterLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[220px_1fr] min-h-screen bg-paper">
      <aside className="bg-ink text-white p-6">{/* Recruiter nav: Dashboard, Post a Job, Listings, Candidates */}</aside>
      <main className="p-9">{children}</main>
    </div>
  );
}
