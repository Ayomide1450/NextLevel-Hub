import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function TermsPage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">Terms of Service</h1>
        <p className="text-ink/50 text-sm mb-8">Last updated: July 2026</p>

        <div className="bg-gold/10 border border-gold/30 rounded-xl p-4 text-sm text-ink/70 mb-8">
          This is a plain-language starting point, not a substitute for legal review — have a lawyer check this
          before relying on it for a real launch, especially around liability, payments, and the recruiter/marketplace terms.
        </div>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Using NextLevel Hub</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          You must be able to form a binding contract to use this platform. You&apos;re responsible for keeping your
          account credentials secure and for all activity under your account.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Accounts</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          One account per person. Your name and email are fixed at signup and can&apos;t be self-service changed —
          contact us if either needs correcting. You can delete your account at any time from Settings.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Recruiter listings</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Recruiters submitting job/opportunity listings are responsible for the accuracy of what they post. Every
          listing is reviewed by our team before it goes live, and we reserve the right to reject or remove any
          listing that&apos;s misleading, discriminatory, or violates these terms.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">AI features</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Resume Studio, Cover Letter generation, and AI Coach use third-party AI models to generate suggestions.
          These are aids, not guarantees — you&apos;re responsible for reviewing and verifying any AI-generated content
          before submitting it as part of a real application.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Premium subscription</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Premium removes daily limits on AI features for the period you&apos;ve paid for. Payments are processed by
          Paystack; refund requests go through the Contact page and are handled case by case.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Acceptable use</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Don&apos;t misuse the platform: no scraping, no abusive automated requests against AI features, no
          impersonation, no posting fraudulent listings or applications.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Disclaimer</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          NextLevel Hub is provided &quot;as is.&quot; We don&apos;t guarantee you&apos;ll win any scholarship, job, or
          opportunity listed or applied to through the platform.
        </p>
      </section>
      <Footer />
    </div>
  );
}
