"use client";
import { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ListTodo } from "lucide-react";
import { hasAdminRank, type AdminRole } from "@/lib/admin-roles";
import ChannelSidebarSection from "./ChannelSidebarSection";
import ChannelView from "./ChannelView";
import NewChannelModal from "./NewChannelModal";
import NewDmModal from "./NewDmModal";
import CreateTaskModal from "./CreateTaskModal";
import type { ChannelSummary, DmSummary } from "./types";

// Deliberately slower than message polling, and slower than a first pass at
// this used (10s) — channel/DM membership rarely changes moment-to-moment,
// and this project's DATABASE_URL is intentionally capped at
// connection_limit=5 for the shared Supabase pooler. AdminShellClient's
// panel-wide unread poll (5s) already keeps badges fresh; this poll is only
// for sidebar list membership (new channels/DMs appearing), so it can
// afford to be the least frequent of the pollers running while this page
// is open.
const CHANNEL_LIST_POLL_MS = 20000;

function TeamChatShellInner() {
  const { data: session } = useSession();
  const role = session?.user?.role as AdminRole | undefined;
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeChannelId = searchParams.get("channel");

  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [dms, setDms] = useState<DmSummary[]>([]);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [showNewDm, setShowNewDm] = useState(false);
  const [taskDraft, setTaskDraft] = useState<{ id: string; content: string } | null>(null);
  // Mobile-only "which pane is showing" state — deliberately NOT derived from the `?channel=` URL
  // param, so it doesn't fight the auto-redirect-to-`general` effect below.
  const [mobileListOpen, setMobileListOpen] = useState(false);

  const loadLists = useCallback(async () => {
    const [channelsRes, dmsRes] = await Promise.all([fetch("/api/admin/channels"), fetch("/api/admin/dm")]);
    if (channelsRes.ok) setChannels((await channelsRes.json()).channels ?? []);
    if (dmsRes.ok) setDms((await dmsRes.json()).dms ?? []);
  }, []);

  useEffect(() => {
    loadLists();
    const interval = setInterval(loadLists, CHANNEL_LIST_POLL_MS);
    return () => clearInterval(interval);
  }, [loadLists]);

  // Default to General the first time nothing is selected.
  useEffect(() => {
    if (!activeChannelId && channels.length > 0) {
      const general = channels.find((c) => c.slug === "general") ?? channels[0];
      if (general) router.replace(`/admin/team-chat?channel=${general.id}`);
    }
  }, [activeChannelId, channels, router]);

  const activeChannel =
    channels.find((c) => c.id === activeChannelId) ??
    (dms.find((d) => d.id === activeChannelId) ? { id: activeChannelId!, name: dms.find((d) => d.id === activeChannelId)!.name, topic: null, slug: null, isCustom: true } : null);
  const isDm = !channels.some((c) => c.id === activeChannelId) && !!dms.some((d) => d.id === activeChannelId);
  const canModerate = hasAdminRank(role, "MANAGER");
  // Show the channel list on mobile whenever there's no resolved channel to show (first load, or a
  // stale/deleted channel id) OR the admin explicitly tapped "back" — using the resolved `activeChannel`
  // object (not the raw id) means an unreachable channel id also falls back to the list instead of
  // stranding the admin on a dead-end pane with nothing to show.
  const showMobileList = !activeChannel || mobileListOpen;

  async function handleCreateChannel(name: string, topic: string, memberAdminIds: string[]) {
    const res = await fetch("/api/admin/channels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, topic, memberAdminIds }),
    });
    if (res.ok) {
      const data = await res.json();
      setShowNewChannel(false);
      await loadLists();
      setMobileListOpen(false);
      router.replace(`/admin/team-chat?channel=${data.channel.id}`);
    }
    return res.ok;
  }

  async function handleCreateDm(memberAdminIds: string[]) {
    const res = await fetch("/api/admin/dm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberAdminIds }),
    });
    if (res.ok) {
      const data = await res.json();
      setShowNewDm(false);
      await loadLists();
      setMobileListOpen(false);
      router.replace(`/admin/team-chat?channel=${data.channel.id}`);
    }
    return res.ok;
  }

  return (
    <div className="relative flex-1 flex min-h-0 bg-white border border-line rounded-2xl overflow-hidden">
      <ChannelSidebarSection
        channels={channels}
        dms={dms}
        activeChannelId={activeChannelId}
        canCreateChannel={canModerate}
        showOnMobile={showMobileList}
        onSelect={(id) => {
          router.replace(`/admin/team-chat?channel=${id}`);
          setMobileListOpen(false);
        }}
        onNewChannel={() => setShowNewChannel(true)}
        onNewDm={() => setShowNewDm(true)}
      />
      {activeChannel ? (
        <ChannelView
          channel={activeChannel}
          isDm={isDm}
          canModerate={canModerate}
          showOnMobile={!showMobileList}
          onBack={() => setMobileListOpen(true)}
          onCreateTask={(msg) => setTaskDraft(msg)}
        />
      ) : (
        <div className="hidden md:flex flex-1 items-center justify-center text-sm text-ink/40">Select a channel to get started.</div>
      )}

      <Link
        href="/admin/team-chat/tasks"
        className="absolute bottom-6 right-6 bg-ink text-white rounded-full p-3 shadow-lg flex items-center gap-2 text-xs font-semibold hover:bg-ink/90"
        title="Tasks"
      >
        <ListTodo size={16} /> Tasks
      </Link>

      {showNewChannel && <NewChannelModal onClose={() => setShowNewChannel(false)} onCreate={handleCreateChannel} />}
      {showNewDm && <NewDmModal onClose={() => setShowNewDm(false)} onCreate={handleCreateDm} />}
      {taskDraft && (
        <CreateTaskModal
          sourceMessage={taskDraft}
          channelId={activeChannelId}
          onClose={() => setTaskDraft(null)}
          onCreated={() => setTaskDraft(null)}
        />
      )}
    </div>
  );
}

export default function TeamChatShell() {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <TeamChatShellInner />
    </Suspense>
  );
}
