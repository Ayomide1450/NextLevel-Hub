import Link from "next/link";

const milestones = [
  { title: "Learn the fundamentals", desc: "Design principles, user research basics, wireframing." },
  { title: "Build a portfolio project", desc: "Redesign an existing app end-to-end and document your process." },
  { title: "Get certified", desc: "Google UX Design Certificate or equivalent." },
  { title: "Apply for internships", desc: "Target 5-10 roles matched to your portfolio strength." },
];

export default async function CareerRoadmapPage({ params }: { params: Promise<{ field: string }> }) {
  const { field } = await params;
  const fieldName = field.replace(/-/g, " ");
  return (
    <div>
      <Link href="/app/learning" className="font-mono text-[13px] text-ink/60 font-semibold mb-6 inline-block">
        ← Back to Learning Hub
      </Link>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1 capitalize">{fieldName} Roadmap</h2>
      <p className="text-ink/60 text-sm mb-8">A suggested path from where you are now to your first role.</p>

      <ul className="space-y-6">
        {milestones.map((m, i) => (
          <li key={m.title} className="flex gap-4 relative">
            {i < milestones.length - 1 && <span className="absolute left-[15px] top-8 bottom-[-24px] w-[1.5px] bg-line-2" />}
            <span className="w-8 h-8 rounded-full bg-ink text-white font-mono text-xs font-semibold flex items-center justify-center flex-shrink-0">{i + 1}</span>
            <div className="bg-white border border-line rounded-2xl p-4 flex-1">
              <div className="text-sm font-semibold text-ink">{m.title}</div>
              <div className="text-[13px] text-ink/50 mt-1">{m.desc}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
