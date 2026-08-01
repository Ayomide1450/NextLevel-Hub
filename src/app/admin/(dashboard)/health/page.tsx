import { redirect } from "next/navigation";

// System Health was merged into the Operations dashboard (connections,
// uptime, and error triage all live in one place now) — this just catches
// anyone with the old URL bookmarked.
export default function AdminHealthPage() {
  redirect("/admin/ops");
}
