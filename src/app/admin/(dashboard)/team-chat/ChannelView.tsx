"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { Send, Paperclip, Pin, MoreHorizontal, Pencil, Trash2, MessageSquareText, Search, Users, ListTodo, X, FileText, Image as ImageIcon, Video, ChevronLeft } from "lucide-react";
import type { ChannelMessage, DmReceipt } from "./types";
import { ROLE_LABEL } from "./types";
import { ROLE_DOT } from "@/lib/admin-roles";
import ThreadPanel from "./ThreadPanel";
import ChannelFilesTab from "./ChannelFilesTab";
import ChannelMembersModal from "./ChannelMembersModal";
import ChannelSearchBar from "./ChannelSearchBar";
import { useStickToBottom } from "@/hooks/useStickToBottom";

const POLL_INTERVAL_MS = 3000;
const QUICK_EMOJI = ["👍", "❤️", "😂", "🎉", "👀", "✅"];

type Tab = "messages" | "files";

function AttachmentIcon({ contentType }: { contentType: string }) {
  if (contentType.startsWith("image/")) return <ImageIcon size={14} />;
  if (contentType.startsWith("video/")) return <Video size={14} />;
  return <FileText size={14} />;
}

export default function ChannelView({
  channel,
  isDm,
  canModerate,
  showOnMobile,
  onBack,
  onCreateTask,
}: {
  channel: { id: string; name: string; topic?: string | null; slug?: string | null };
  isDm: boolean;
  canModerate: boolean;
  showOnMobile: boolean;
  onBack?: () => void;
  onCreateTask: (fromMessage: { id: string; content: string }) => void;
}) {
  const { data: session } = useSession();
  const selfId = session?.user?.id;
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [dmReceipts, setDmReceipts] = useState<DmReceipt[]>([]);
  const [pinned, setPinned] = useState<ChannelMessage[]>([]);
  const [showPinned, setShowPinned] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [openMenuFor, setOpenMenuFor] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [threadMessageId, setThreadMessageId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("messages");
  const [showMembers, setShowMembers] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [error, setError] = useState("");
  const { containerRef, bottomRef, handleScroll, notifyOwnAction, scrollToBottomIfNeeded } = useStickToBottom(channel.id);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Guards against a slow in-flight fetch for the PREVIOUS channel resolving
  // after the admin has already switched to a different one — without this,
  // a stale response can land after the reset-on-channel-change effect below
  // and clobber the new channel's state with the old channel's messages.
  const activeChannelIdRef = useRef(channel.id);
  activeChannelIdRef.current = channel.id;

  const canPost = !(channel.slug === "announcements" && !canModerate);

  // Read receipt shown once, on the most recent message the current admin
  // sent — same "Seen" convention as iMessage/WhatsApp rather than a marker
  // on every bubble. Reuses ChannelMember.lastReadAt (fetched as
  // `dmReceipts` alongside messages), so there's no separate per-message
  // read model to maintain.
  const lastOwnMessageId = isDm ? [...messages].reverse().find((m) => m.senderId === selfId && !m.deletedAt)?.id ?? null : null;

  const loadMessages = useCallback(async (force = false) => {
    const requestedChannelId = channel.id;
    const res = await fetch(`/api/admin/channels/${requestedChannelId}/messages`);
    if (!res.ok || activeChannelIdRef.current !== requestedChannelId) return;
    const data = await res.json();
    if (activeChannelIdRef.current !== requestedChannelId) return;
    // `force` marks this load as the result of the current admin's own action (e.g. an attachment
    // they just uploaded) rather than a background poll tick — see useStickToBottom's notifyOwnAction.
    if (force) notifyOwnAction();
    setMessages(data.messages ?? []);
    setDmReceipts(data.dmReceipts ?? []);
  }, [channel.id, notifyOwnAction]);

  const loadPinned = useCallback(async () => {
    const requestedChannelId = channel.id;
    const res = await fetch(`/api/admin/channels/${requestedChannelId}/pins`);
    if (!res.ok || activeChannelIdRef.current !== requestedChannelId) return;
    const data = await res.json();
    if (activeChannelIdRef.current !== requestedChannelId) return;
    setPinned(data.pinned ?? []);
  }, [channel.id]);

  useEffect(() => {
    setMessages([]);
    setShowPinned(false);
    setTab("messages");
    loadMessages();
    loadPinned();
    const interval = setInterval(loadMessages, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [channel.id, loadMessages, loadPinned]);

  useEffect(() => {
    fetch(`/api/admin/channels/${channel.id}/read`, { method: "POST" }).catch(() => {});
  }, [channel.id, messages.length]);

  useEffect(() => {
    scrollToBottomIfNeeded();
  }, [messages, scrollToBottomIfNeeded]);

  async function handleSend() {
    const content = input.trim();
    if (!content || sending) return;
    setInput("");
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/channels/${channel.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        notifyOwnAction();
        setMessages((prev) => [...prev, data.message]);
      } else {
        setError(data.error || "Couldn't send that message — please try again.");
      }
    } finally {
      setSending(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch(`/api/admin/channels/${channel.id}/attachments`, { method: "POST", body: formData });
    if (res.ok) {
      loadMessages(true);
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Couldn't upload this file — please try again.");
    }
  }

  async function toggleReaction(messageId: string, emoji: string) {
    await fetch(`/api/admin/channels/${channel.id}/messages/${messageId}/reactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emoji }),
    });
    loadMessages();
  }

  async function saveEdit(messageId: string) {
    const content = editValue.trim();
    if (!content) return;
    await fetch(`/api/admin/channels/${channel.id}/messages/${messageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    setEditingId(null);
    loadMessages();
  }

  async function deleteMessage(messageId: string) {
    await fetch(`/api/admin/channels/${channel.id}/messages/${messageId}`, { method: "DELETE" });
    setOpenMenuFor(null);
    loadMessages();
  }

  async function togglePin(messageId: string, currentlyPinned: boolean) {
    await fetch(`/api/admin/channels/${channel.id}/messages/${messageId}/pin`, { method: currentlyPinned ? "DELETE" : "POST" });
    setOpenMenuFor(null);
    loadMessages();
    loadPinned();
  }

  // Signed URLs aren't fetched until someone actually opens an attachment —
  // see the comment on the messages GET route for why.
  async function openAttachment(attachmentId: string) {
    const res = await fetch(`/api/admin/channels/${channel.id}/attachments/${attachmentId}/signed-url`);
    if (!res.ok) return;
    const { signedUrl } = await res.json();
    if (signedUrl) window.open(signedUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <div className={`${showOnMobile ? "flex" : "hidden"} md:flex flex-col flex-1 min-w-0 h-full`}>
      <div className="border-b border-line px-4 py-3 flex items-center gap-3 shrink-0">
        {onBack && (
          <button onClick={onBack} aria-label="Back to channels" className="md:hidden text-ink/60 hover:text-ink p-1 -ml-1 shrink-0">
            <ChevronLeft size={18} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-display font-semibold text-ink truncate">{channel.name}</h3>
          {channel.topic && <p className="text-xs text-ink/50 truncate">{channel.topic}</p>}
        </div>
        <button
          onClick={() => setShowPinned((v) => !v)}
          className={`text-xs flex items-center gap-1 px-2.5 py-1.5 rounded-lg ${showPinned ? "bg-ink text-white" : "text-ink/60 hover:bg-muted"}`}
        >
          <Pin size={13} /> {pinned.length}
        </button>
        <button onClick={() => setShowSearch(true)} title="Search" className="text-ink/60 hover:text-ink p-1.5">
          <Search size={16} />
        </button>
        {!isDm && (
          <button onClick={() => setShowMembers(true)} title="Members" className="text-ink/60 hover:text-ink p-1.5">
            <Users size={16} />
          </button>
        )}
        <button
          onClick={() => setTab(tab === "messages" ? "files" : "messages")}
          className={`text-xs px-2.5 py-1.5 rounded-lg ${tab === "files" ? "bg-ink text-white" : "text-ink/60 hover:bg-muted"}`}
        >
          Files
        </button>
      </div>

      {showPinned && (
        <div className="border-b border-line bg-gold/10 px-4 py-2 max-h-32 overflow-y-auto shrink-0">
          {pinned.length === 0 && <p className="text-xs text-ink/40">No pinned messages.</p>}
          {pinned.map((m) => (
            <div key={m.id} className="text-xs text-ink/75 py-1 flex items-start gap-2">
              <span className="font-semibold">{m.senderName}:</span>
              <span className="truncate">{m.content}</span>
            </div>
          ))}
        </div>
      )}

      {tab === "files" ? (
        <ChannelFilesTab channelId={channel.id} />
      ) : (
        <>
          <div ref={containerRef} onScroll={handleScroll} className="flex-1 overflow-y-auto p-4 space-y-0.5">
            {messages.length === 0 && <p className="text-xs text-ink/40">No messages yet — say hello.</p>}
            {messages.map((m, index) => {
              const own = m.senderId === selfId;
              const isPinned = !!m.pinnedAt;
              const isDeleted = !!m.deletedAt;
              // Consecutive messages from the same sender within 5 minutes are
              // grouped: no repeated name/role header, tighter spacing — the
              // same visual convention Slack/Teams use to cut down clutter.
              const prev = messages[index - 1];
              const grouped =
                !!prev &&
                prev.senderId === m.senderId &&
                new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
              return (
                <div key={m.id} className={`group max-w-[65%] ${own ? "ml-auto" : ""} ${grouped ? "mt-0.5" : "mt-3"}`}>
                  {!own && !grouped && (
                    <div className="flex items-center gap-1.5 text-[11px] text-ink/50 font-semibold mb-1">
                      {m.senderName}
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ROLE_DOT[m.senderRole] ?? "bg-ink/30"}`} />
                      <span className="font-normal text-ink/35">{ROLE_LABEL[m.senderRole] ?? m.senderRole}</span>
                    </div>
                  )}
                  <div className="relative">
                    {editingId === m.id ? (
                      <div className="flex gap-1.5">
                        <input
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && saveEdit(m.id)}
                          className="flex-1 border border-line-2 rounded-lg px-2.5 py-1.5 text-sm"
                          autoFocus
                        />
                        <button onClick={() => saveEdit(m.id)} className="text-xs text-teal font-semibold">Save</button>
                        <button onClick={() => setEditingId(null)} className="text-xs text-ink/40">Cancel</button>
                      </div>
                    ) : (
                      <div
                        className={`text-sm rounded-xl px-3.5 py-2.5 whitespace-pre-wrap ${
                          isDeleted ? "italic text-ink/35 bg-muted" : own ? "bg-ink text-white" : "bg-muted text-ink"
                        } ${isPinned ? "ring-2 ring-gold" : ""}`}
                      >
                        {isDeleted ? "Message deleted" : m.content}
                      </div>
                    )}

                    {!isDeleted && (
                      <div className={`opacity-0 group-hover:opacity-100 absolute -top-3 ${own ? "left-0" : "right-0"} flex items-center gap-0.5 bg-white border border-line rounded-lg shadow-sm px-1`}>
                        {QUICK_EMOJI.slice(0, 3).map((emoji) => (
                          <button key={emoji} onClick={() => toggleReaction(m.id, emoji)} className="text-xs px-1 hover:scale-125 transition-transform">
                            {emoji}
                          </button>
                        ))}
                        <button onClick={() => setOpenMenuFor(openMenuFor === m.id ? null : m.id)} className="text-ink/50 hover:text-ink px-1">
                          <MoreHorizontal size={13} />
                        </button>
                        {openMenuFor === m.id && (
                          <div className="absolute top-full right-0 mt-1 bg-white border border-line rounded-lg shadow-md py-1 w-44 z-10 text-left">
                            <button onClick={() => { setThreadMessageId(m.id); setOpenMenuFor(null); }} className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 hover:bg-muted">
                              <MessageSquareText size={13} /> Reply in thread
                            </button>
                            {own && (
                              <button onClick={() => { setEditingId(m.id); setEditValue(m.content); setOpenMenuFor(null); }} className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 hover:bg-muted">
                                <Pencil size={13} /> Edit
                              </button>
                            )}
                            {canModerate && (
                              <button onClick={() => togglePin(m.id, isPinned)} className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 hover:bg-muted">
                                <Pin size={13} /> {isPinned ? "Unpin" : "Pin"}
                              </button>
                            )}
                            {canModerate && (
                              <button onClick={() => onCreateTask({ id: m.id, content: m.content })} className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 hover:bg-muted">
                                <ListTodo size={13} /> Create task
                              </button>
                            )}
                            {(own || canModerate) && (
                              <button onClick={() => deleteMessage(m.id)} className="w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 hover:bg-muted text-coral">
                                <Trash2 size={13} /> Delete
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {!isDeleted && !!m.attachments?.length && (
                    <div className={`flex flex-col gap-1 mt-1 ${own ? "items-end" : ""}`}>
                      {m.attachments.map((a) => (
                        <button
                          key={a.id}
                          onClick={() => openAttachment(a.id)}
                          className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 border border-line text-ink/75 hover:bg-muted bg-white"
                        >
                          <AttachmentIcon contentType={a.contentType} />
                          <span className="truncate max-w-[220px]">{a.filename}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {m.reactions.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {Object.entries(
                        m.reactions.reduce<Record<string, number>>((acc, r) => {
                          acc[r.emoji] = (acc[r.emoji] ?? 0) + 1;
                          return acc;
                        }, {})
                      ).map(([emoji, count]) => (
                        <button key={emoji} onClick={() => toggleReaction(m.id, emoji)} className="text-[11px] bg-muted rounded-full px-2 py-0.5">
                          {emoji} {count}
                        </button>
                      ))}
                    </div>
                  )}

                  {!!m._count?.replies && (
                    <button onClick={() => setThreadMessageId(m.id)} className="text-[11px] text-teal font-semibold mt-1">
                      {m._count.replies} {m._count.replies === 1 ? "reply" : "replies"}
                    </button>
                  )}

                  <div className={`text-[10px] text-ink/35 mt-0.5 ${own ? "text-right" : ""}`}>
                    {new Date(m.createdAt).toLocaleString([], { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" })}
                    {m.editedAt && " (edited)"}
                  </div>
                  {m.id === lastOwnMessageId && (() => {
                    const seenBy = dmReceipts.filter((r) => r.lastReadAt && new Date(r.lastReadAt) >= new Date(m.createdAt));
                    if (seenBy.length === 0) return null;
                    return (
                      <div className="text-[10px] text-ink/35 text-right mt-0.5">
                        {seenBy.length === dmReceipts.length ? "Seen" : `Seen by ${seenBy.map((r) => r.adminName).join(", ")}`}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>

          {error && <div className="px-4 text-xs text-coral">{error}</div>}

          {canPost ? (
            <div className="border-t border-line p-3 flex gap-2 shrink-0">
              <input type="file" ref={fileInputRef} onChange={handleFileSelected} className="hidden" />
              <button onClick={() => fileInputRef.current?.click()} className="text-ink/50 hover:text-ink p-2" title="Attach file">
                <Paperclip size={17} />
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSend()}
                placeholder={`Message ${channel.name}...`}
                className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm"
              />
              <button
                onClick={handleSend}
                disabled={sending || !input.trim()}
                className="bg-gold text-ink rounded-lg px-4 disabled:opacity-60 flex items-center gap-1.5 text-sm font-semibold"
              >
                <Send size={15} /> Send
              </button>
            </div>
          ) : (
            <div className="border-t border-line p-3 text-xs text-ink/40 text-center shrink-0">Only Manager+ can post here.</div>
          )}
        </>
      )}

      {threadMessageId && (
        <ThreadPanel
          channelId={channel.id}
          messageId={threadMessageId}
          onClose={() => setThreadMessageId(null)}
        />
      )}
      {showMembers && <ChannelMembersModal channelId={channel.id} onClose={() => setShowMembers(false)} />}
      {showSearch && <ChannelSearchBar channelId={channel.id} onClose={() => setShowSearch(false)} />}
    </div>
  );
}
