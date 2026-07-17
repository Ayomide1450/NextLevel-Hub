import LiveChatClient from "./LiveChatClient";

export default function AdminLiveChatPage() {
  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Live Chat</h2>
      <p className="text-sm text-ink/60 mb-6">Waiting conversations any Staff+ admin can claim, plus your own active ones.</p>
      <LiveChatClient />
    </div>
  );
}
