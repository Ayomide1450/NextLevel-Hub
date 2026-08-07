"use client";
import { Hash, Lock, Plus, MessageSquare } from "lucide-react";
import type { ChannelSummary, DmSummary } from "./types";

export default function ChannelSidebarSection({
  channels,
  dms,
  activeChannelId,
  canCreateChannel,
  showOnMobile,
  onSelect,
  onNewChannel,
  onNewDm,
}: {
  channels: ChannelSummary[];
  dms: DmSummary[];
  activeChannelId: string | null;
  canCreateChannel: boolean;
  showOnMobile: boolean;
  onSelect: (id: string) => void;
  onNewChannel: () => void;
  onNewDm: () => void;
}) {
  const builtIns = channels.filter((c) => !c.isCustom);
  const custom = channels.filter((c) => c.isCustom && !c.archivedAt);

  return (
    <div className={`${showOnMobile ? "flex" : "hidden"} md:flex flex-col w-full md:w-64 md:shrink-0 md:border-r border-line bg-white h-full overflow-hidden`}>
      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        <NavGroup title="Channels">
          {builtIns.map((c) => (
            <ChannelRow key={c.id} channel={c} active={c.id === activeChannelId} onClick={() => onSelect(c.id)} />
          ))}
        </NavGroup>

        {(custom.length > 0 || canCreateChannel) && (
          <NavGroup
            title="Custom Channels"
            action={canCreateChannel ? { label: "New channel", onClick: onNewChannel } : undefined}
          >
            {custom.map((c) => (
              <ChannelRow key={c.id} channel={c} active={c.id === activeChannelId} onClick={() => onSelect(c.id)} />
            ))}
            {custom.length === 0 && <p className="text-xs text-ink/35 px-2 py-1">No custom channels yet.</p>}
          </NavGroup>
        )}

        <NavGroup title="Direct Messages" action={{ label: "New DM", onClick: onNewDm }}>
          {dms.map((dm) => (
            <button
              key={dm.id}
              onClick={() => onSelect(dm.id)}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-left ${
                dm.id === activeChannelId ? "bg-ink text-white" : "text-ink/75 hover:bg-muted"
              }`}
            >
              <MessageSquare size={15} className="shrink-0 opacity-60" />
              <span className="truncate flex-1">{dm.name}</span>
              {dm.unreadCount > 0 && (
                <span className="bg-teal text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0">
                  {dm.unreadCount > 9 ? "9+" : dm.unreadCount}
                </span>
              )}
            </button>
          ))}
          {dms.length === 0 && <p className="text-xs text-ink/35 px-2 py-1">No direct messages yet.</p>}
        </NavGroup>
      </div>
    </div>
  );
}

function NavGroup({ title, action, children }: { title: string; action?: { label: string; onClick: () => void }; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center justify-between px-2 mb-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink/40">{title}</span>
        {action && (
          <button onClick={action.onClick} title={action.label} aria-label={action.label} className="text-ink/40 hover:text-ink">
            <Plus size={14} />
          </button>
        )}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function ChannelRow({ channel, active, onClick }: { channel: ChannelSummary; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-left ${
        active ? "bg-ink text-white" : "text-ink/75 hover:bg-muted"
      }`}
    >
      {channel.isCustom ? <Lock size={14} className="shrink-0 opacity-60" /> : <Hash size={14} className="shrink-0 opacity-60" />}
      <span className="truncate flex-1">{channel.name}</span>
      {channel.unreadCount > 0 && (
        <span className="bg-teal text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0">
          {channel.unreadCount > 9 ? "9+" : channel.unreadCount}
        </span>
      )}
    </button>
  );
}
