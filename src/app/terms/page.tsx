import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function TermsOfServicePage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[720px] mx-auto px-8 py-16">
        <h1 className="font-display text-[32px] text-ink font-semibold mb-6">Terms of Service</h1>
        <p className="text-ink/60 text-[15px] leading-7 mb-4">
          This is placeholder legal copy for Terms of Service. Replace with your actual terms before launch —
          ideally reviewed by counsel familiar with the jurisdictions you operate in.
        </p>
        <p className="text-ink/60 text-[15px] leading-7">Last updated: July 2026.</p>
      </section>
      <Footer />
    </div>
  );
}
