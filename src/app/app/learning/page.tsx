import Link from "next/link";
import { BookOpen, PlayCircle, Award, Map } from "lucide-react";

const resources = [
  { icon: PlayCircle, title: "Google UX Design Certificate", type: "Certificate", provider: "Coursera" },
  { icon: BookOpen, title: "Don't Make Me Think", type: "Book", provider: "Steve Krug" },
  { icon: Award, title: "Figma for Beginners", type: "Free Course", provider: "YouTube" },
  { icon: PlayCircle, title: "Product Thinking Bootcamp", type: "Bootcamp", provider: "Springboard" },
];

const roadmaps = ["UX Design", "Data Science", "Cybersecurity", "Product Management"];

export default function LearningHubPage() {
  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Learning Hub</h2>
      <p className="text-ink/60 text-sm mb-6">Curated resources based on your career interests.</p>

      <h3 className="text-base font-semibold text-ink mb-3">Career roadmaps</h3>
      <div className="flex flex-wrap gap-2.5 mb-8">
        {roadmaps.map((r) => (
          <Link key={r} href={`/app/learning/roadmap/${r.toLowerCase().replace(/\s+/g, "-")}`} className="flex items-center gap-2 bg-white border border-line rounded-xl px-4 py-2.5 text-sm font-medium text-ink hover:border-ink">
            <Map size={15} /> {r}
          </Link>
        ))}
      </div>

      <h3 className="text-base font-semibold text-ink mb-3">Recommended for you</h3>
      <div className="grid md:grid-cols-2 gap-4">
        {resources.map((r) => (
          <div key={r.title} className="bg-white border border-line rounded-2xl p-5 flex gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center flex-shrink-0">
              <r.icon size={18} className="text-ink" />
            </span>
            <div>
              <div className="text-sm font-semibold text-ink">{r.title}</div>
              <div className="text-xs text-ink/50 mt-1">{r.type} · {r.provider}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
