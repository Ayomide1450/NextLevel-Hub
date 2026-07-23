import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function AboutPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[720px] mx-auto px-8 py-16">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">About</div>
        <h1 className="font-display text-[40px] text-ink font-semibold mt-3 mb-6">Built for people going somewhere.</h1>
        <p className="text-ink/65 text-[15.5px] leading-8 mb-4">
          Opportunities are scattered across hundreds of websites, and even after finding one, most people struggle to prepare a competitive application. NextLevel Hub exists to close that gap — combining opportunity discovery with the AI tools it actually takes to win.
        </p>
        <p className="text-ink/65 text-[15.5px] leading-8">
          We&apos;re building for students, graduates, professionals, and researchers — anyone whose next step depends on finding, and winning, the right opportunity.
        </p>
      </section>
      </main>
      <Footer />
    </div>
  );
}
