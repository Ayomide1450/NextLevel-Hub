import Link from "next/link";
import { Mail } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

export default async function CoverLettersListPage() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const letters = await prisma.coverLetter.findMany({
    where: { userId: session.user.id },
    include: { opportunity: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold mb-1">Cover letters</h2>
          <p className="text-ink/65 text-sm">{letters.length} generated</p>
        </div>
        <Link href="/app/cover-letters/new" className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl">
          + New cover letter
        </Link>
      </div>

      {letters.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-ink/50 text-sm">No cover letters yet.</div>
      ) : (
        <div className="bg-white border border-line rounded-2xl overflow-hidden">
          {letters.map((l, i) => (
            <Link key={l.id} href={`/app/cover-letters/${l.id}`} className={`flex items-center gap-3.5 px-5 py-4 ${i < letters.length - 1 ? "border-b border-line" : ""}`}>
              <span className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                <Mail size={16} className="text-ink" />
              </span>
              <div>
                <div className="text-sm font-semibold text-ink">{l.opportunity?.title || "General cover letter"}</div>
                <div className="text-xs text-ink/50 font-mono mt-0.5">{l.createdAt.toLocaleDateString()}</div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
