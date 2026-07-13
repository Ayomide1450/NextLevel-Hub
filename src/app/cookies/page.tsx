import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function CookiePolicyPage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[720px] mx-auto px-8 py-16">
        <h1 className="font-display text-[32px] text-ink font-semibold mb-6">Cookie Policy</h1>
        <p className="text-ink/60 text-[15px] leading-7 mb-4">
          This is placeholder legal copy for Cookie Policy. Replace with your actual policy before launch,
          listing the specific cookies/analytics tools you use (e.g. Vercel Analytics, PostHog).
        </p>
        <p className="text-ink/60 text-[15px] leading-7">Last updated: July 2026.</p>
      </section>
      <Footer />
    </div>
  );
}
