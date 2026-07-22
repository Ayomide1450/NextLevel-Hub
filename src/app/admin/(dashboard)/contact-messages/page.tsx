import { prisma } from "@/lib/prisma";
import ContactMessageRow from "./ContactMessageRow";

export default async function AdminContactMessagesPage() {
  const messages = await prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" } });
  const unreplied = messages.filter((m) => !m.repliedAt).length;

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Contact Messages</h2>
      <p className="text-sm text-ink/60 mb-6">
        {messages.length} message{messages.length === 1 ? "" : "s"}
        {unreplied > 0 && <span className="text-gold-deep font-semibold"> · {unreplied} awaiting reply</span>}
      </p>

      {messages.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing yet.</div>
      )}

      <div className="space-y-3">
        {messages.map((m) => (
          <ContactMessageRow
            key={m.id}
            id={m.id}
            name={m.name}
            email={m.email}
            message={m.message}
            createdAt={m.createdAt.toISOString()}
            adminReply={m.adminReply}
            repliedAt={m.repliedAt?.toISOString() ?? null}
            repliedBy={m.repliedBy}
          />
        ))}
      </div>
    </div>
  );
}
