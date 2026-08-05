import TeamChatShell from "./TeamChatShell";

export default function AdminTeamChatPage() {
  return (
    <div className="flex flex-col h-[calc(100dvh-theme(spacing.9)*2)]">
      <div className="mb-4">
        <h2 className="font-display text-2xl text-ink font-semibold mb-1">Team chat</h2>
        <p className="text-sm text-ink/65">
          Channels, direct messages, and shared tasks for the admin team — visibility follows rank for
          built-in channels, and explicit invites for everything else.
        </p>
      </div>
      <TeamChatShell />
    </div>
  );
}
