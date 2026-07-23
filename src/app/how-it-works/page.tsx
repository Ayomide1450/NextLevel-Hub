import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

const gates = [
  { num: "GATE 01", title: "Discover", desc: "Complete your profile once. Our AI continuously matches you against 12,400+ live opportunities — scholarships, jobs, grants, fellowships — and ranks them by fit." },
  { num: "GATE 02", title: "Prepare", desc: "Upload your resume for an instant ATS score and section-by-section feedback. Generate a tailored cover letter for any opportunity in seconds." },
  { num: "GATE 03", title: "Apply", desc: "Apply directly on the official site — we never intercept your application. We just make sure you never miss a deadline." },
  { num: "GATE 04", title: "Arrive", desc: "Track every application's status from Interested through Offer, with reminders, notes, and a full history in one place." },
];

export default function HowItWorksPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[900px] mx-auto px-8 py-16">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">How it works</div>
        <h1 className="font-display text-[40px] text-ink font-semibold mt-3 mb-10">Four gates to your next level.</h1>
        <div className="space-y-8">
          {gates.map((g) => (
            <div key={g.title} className="border-t border-line pt-6">
              <div className="font-mono text-xs text-gold-deep font-semibold mb-2">{g.num}</div>
              <h2 className="font-display text-2xl text-ink font-semibold mb-2">{g.title}</h2>
              <p className="text-ink/65 text-[15px] max-w-[600px]">{g.desc}</p>
            </div>
          ))}
        </div>
      </section>
      </main>
      <Footer />
    </div>
  );
}
