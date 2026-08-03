import TeamChatClient from "./TeamChatClient";

export default function AdminTeamChatPage() {
  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Team Chat</h2>
      <p className="text-sm text-ink/65 mb-6">
        A shared channel for every admin — reports, handoffs, and status updates. Everyone with Staff rank or
        above sees the same thread.
      </p>
      <TeamChatClient />
    </div>
  );
}
