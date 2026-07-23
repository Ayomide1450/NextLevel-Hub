import { prisma } from "@/lib/prisma";
import ContactMessageRow from "./ContactMessageRow";
import ContactMessagesToolbar from "./ContactMessagesToolbar";
import Pagination from "./Pagination";

const PAGE_SIZE = 15;

export default async function AdminContactMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; category?: string; sort?: string; page?: string }>;
}) {
  const { q, status, category, sort, page } = await searchParams;
  const currentPage = Math.max(1, parseInt(page || "1", 10) || 1);

  const where = {
    ...(status ? { status } : { status: { not: "ARCHIVED" } }),
    ...(category ? { category } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
            { subject: { contains: q, mode: "insensitive" as const } },
            { message: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [messages, total, openCount] = await Promise.all([
    prisma.contactMessage.findMany({
      where,
      orderBy: { createdAt: sort === "oldest" ? "asc" : "desc" },
      skip: (currentPage - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.contactMessage.count({ where }),
    prisma.contactMessage.count({ where: { status: "OPEN" } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Support Dashboard</h2>
      <p className="text-sm text-ink/65 mb-6">
        {total} message{total === 1 ? "" : "s"}
        {openCount > 0 && <span className="text-gold-deep font-semibold"> · {openCount} open</span>}
      </p>

      <ContactMessagesToolbar />

      {messages.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40 mt-4">
          {q || status || category ? "No messages match your filters." : "Nothing yet."}
        </div>
      )}

      <div className="space-y-3 mt-4">
        {messages.map((m) => (
          <ContactMessageRow
            key={m.id}
            id={m.id}
            name={m.name}
            email={m.email}
            subject={m.subject}
            category={m.category}
            message={m.message}
            status={m.status}
            assignedTo={m.assignedTo}
            createdAt={m.createdAt.toISOString()}
            adminReply={m.adminReply}
            repliedAt={m.repliedAt?.toISOString() ?? null}
            repliedBy={m.repliedBy}
          />
        ))}
      </div>

      <Pagination currentPage={currentPage} totalPages={totalPages} />
    </div>
  );
}
