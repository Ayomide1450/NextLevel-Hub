import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function ForRecruitersPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[900px] mx-auto px-8 py-16">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">For Recruiters</div>
        <h1 className="font-display text-[40px] text-ink font-semibold mt-3 mb-5 max-w-[600px]">Reach candidates who are already prepared.</h1>
        <p className="text-ink/65 text-[15.5px] max-w-[560px] mb-10">
          Post roles to a pool of candidates who&apos;ve already had their resumes reviewed and their goals matched by AI — so you spend less time filtering and more time interviewing.
        </p>
        <div className="grid md:grid-cols-3 gap-5">
          {[
            { title: "Post a role", desc: "List openings directly to our opportunity board — free for the first 3 listings." },
            { title: "Search candidates", desc: "Find candidates who've opted in to recruiter search — by skills, education, and career interests — before they've even applied." },
            { title: "Manage your pipeline", desc: "Track applicants through every stage, message candidates directly, and schedule video interviews — all in one place." },
          ].map((f) => (
            <div key={f.title} className="bg-white border border-line rounded-2xl p-6">
              <h2 className="font-display text-lg text-ink font-semibold mb-2">{f.title}</h2>
              <p className="text-[13.5px] text-ink/65">{f.desc}</p>
            </div>
          ))}
        </div>
        <Link href="/recruiter/signup" className="inline-block mt-10 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">Create a recruiter account</Link>
      </section>
      </main>
      <Footer />
    </div>
  );
}
