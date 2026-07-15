import { prisma } from "@/lib/prisma";

export default async function AdminContactMessagesPage() {
  const messages = await prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Contact Messages</h2>
      <p className="text-sm text-ink/60 mb-6">
        {messages.length} message{messages.length === 1 ? "" : "s"} — includes both the Contact page form and
        escalated Help Assistant conversations.
      </p>

      {messages.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing yet.</div>
      )}

      <div className="space-y-3">
        {messages.map((m) => (
          <details key={m.id} className="bg-white border border-line rounded-2xl p-5">
            <summary className="cursor-pointer flex justify-between items-center">
              <div>
                <span className="font-semibold text-ink text-sm">{m.name}</span>
                <span className="text-ink/50 text-xs ml-2">{m.email}</span>
              </div>
              <span className="text-ink/40 text-xs font-mono">{m.createdAt.toLocaleString()}</span>
            </summary>
            <p className="text-sm text-ink whitespace-pre-wrap mt-3 pt-3 border-t border-line">{m.message}</p>
            <a href={`mailto:${m.email}`} className="inline-block mt-3 text-teal text-xs font-semibold">
              Reply by email →
            </a>
          </details>
        ))}
      </div>
    </div>
  );
}
