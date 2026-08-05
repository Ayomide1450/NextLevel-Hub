import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import TasksBoardClient from "./TasksBoardClient";

export default function AdminTasksPage() {
  return (
    <div>
      <Link href="/admin/team-chat" className="text-xs text-ink/50 hover:text-ink flex items-center gap-1 mb-3">
        <ArrowLeft size={13} /> Back to team chat
      </Link>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Tasks</h2>
      <p className="text-sm text-ink/65 mb-6">
        Lightweight action-item tracking for the admin team — Manager+ create and assign, anyone updates
        their own task&apos;s status and adds comments.
      </p>
      <TasksBoardClient />
    </div>
  );
}
