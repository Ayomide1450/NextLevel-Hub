"use client";
import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { Plus } from "lucide-react";
import { hasAdminRank, type AdminRole } from "@/lib/admin-roles";
import type { AdminTask, AdminTaskStatus } from "../types";
import CreateTaskModal from "../CreateTaskModal";
import TaskDetailPanel from "./TaskDetailPanel";

const COLUMNS: { status: AdminTaskStatus; label: string }[] = [
  { status: "TODO", label: "To Do" },
  { status: "IN_PROGRESS", label: "In Progress" },
  { status: "WAITING_REVIEW", label: "Waiting Review" },
  { status: "COMPLETED", label: "Completed" },
];

const POLL_INTERVAL_MS = 8000;

export default function TasksBoardClient() {
  const { data: session } = useSession();
  const role = session?.user?.role as AdminRole | undefined;
  const canCreate = hasAdminRank(role, "MANAGER");

  const [tasks, setTasks] = useState<AdminTask[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedTask, setSelectedTask] = useState<AdminTask | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/tasks");
    if (res.ok) setTasks((await res.json()).tasks ?? []);
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [load]);

  return (
    <div>
      <div className="flex justify-end mb-4">
        {canCreate && (
          <button
            onClick={() => setShowCreate(true)}
            className="bg-gold text-ink rounded-lg px-3.5 py-2 text-sm font-semibold flex items-center gap-1.5"
          >
            <Plus size={15} /> New task
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {COLUMNS.map((col) => {
          const columnTasks = tasks.filter((t) => t.status === col.status);
          return (
            <div key={col.status} className="bg-muted/40 rounded-2xl p-3 min-h-[200px]">
              <div className="flex items-center justify-between mb-3 px-1">
                <h4 className="text-xs font-semibold text-ink/60 uppercase tracking-wide">{col.label}</h4>
                <span className="text-[11px] text-ink/40">{columnTasks.length}</span>
              </div>
              <div className="space-y-2">
                {columnTasks.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTask(t)}
                    className="w-full text-left bg-white border border-line rounded-xl p-3 hover:shadow-sm"
                  >
                    <p className="text-sm text-ink font-medium truncate">{t.title}</p>
                    <div className="flex items-center justify-between mt-1.5 text-[11px] text-ink/45">
                      <span>{t.assignedToName ?? "Unassigned"}</span>
                      {t.dueDate && <span>{new Date(t.dueDate).toLocaleDateString()}</span>}
                    </div>
                  </button>
                ))}
                {columnTasks.length === 0 && <p className="text-xs text-ink/30 px-1">Nothing here.</p>}
              </div>
            </div>
          );
        })}
      </div>

      {showCreate && (
        <CreateTaskModal
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            load();
          }}
        />
      )}
      {selectedTask && (
        <TaskDetailPanel
          task={selectedTask}
          onClose={() => setSelectedTask(null)}
          onChanged={() => {
            load();
          }}
        />
      )}
    </div>
  );
}
