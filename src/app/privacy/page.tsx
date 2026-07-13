import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function PrivacyPolicyPage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[720px] mx-auto px-8 py-16">
        <h1 className="font-display text-[32px] text-ink font-semibold mb-6">Privacy Policy</h1>
        <p className="text-ink/60 text-[15px] leading-7 mb-4">
          This is placeholder legal copy for Privacy Policy. Replace with your actual policy text before launch —
          ideally reviewed by counsel familiar with data protection law in your operating countries (e.g. NDPR in Nigeria, GDPR for EU users).
        </p>
        <p className="text-ink/60 text-[15px] leading-7">Last updated: July 2026.</p>
      </section>
      <Footer />
    </div>
  );
}
