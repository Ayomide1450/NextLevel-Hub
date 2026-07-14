import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function PrivacyPolicyPage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">Privacy Policy</h1>
        <p className="text-ink/50 text-sm mb-8">Last updated: July 2026</p>

        <div className="bg-gold/10 border border-gold/30 rounded-xl p-4 text-sm text-ink/70 mb-8">
          This policy describes, in plain language, what NextLevel Hub actually collects and why. It is not a
          substitute for legal advice — have it reviewed by counsel familiar with data protection law in the
          countries you operate in (e.g. NDPR in Nigeria, GDPR for EU users) before relying on it.
        </div>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">What we collect</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>Account info: name, email, and password (stored as a one-way hash, never in plain text)</li>
          <li>Profile info you choose to add: gender, phone number, country, education, career interests, profile photo, resume file</li>
          <li>Content you generate: cover letters, resume analyses, AI Coach conversations, saved opportunities, and applications you track</li>
          <li>Payment info: if you subscribe to Premium, payments are processed entirely by Paystack — we never see or store your card details</li>
          <li>Basic technical info: IP address and browser info, used for security (e.g. detecting suspicious logins) and error diagnostics</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">How we use it</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>To operate your account and the features you use (search, saved opportunities, application tracking)</li>
          <li>To power AI features (Resume Studio, Cover Letters, AI Coach) — your inputs are sent to our AI provider (Groq) solely to generate the response you requested, not for training their models</li>
          <li>To send you account-related email: verification, password resets, and (if you opt in) announcements or campaign messages</li>
          <li>To detect and prevent abuse, fraud, and security issues</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">What we don&apos;t do</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>We don&apos;t sell your personal data to third parties</li>
          <li>We don&apos;t show ads or let advertisers target you</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Who we share it with</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Only the service providers required to run the platform: Supabase (database and file storage), Resend
          (transactional email), Groq (AI processing), and Paystack (payment processing). Each only receives the
          minimum data needed to perform their specific function.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Your rights</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          You can update most of your profile information directly in Settings. You can delete your account
          entirely from Settings → Danger Zone — this permanently removes your data. For anything else, including
          a full data export request, use the Contact page.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Changes to this policy</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          If this policy changes materially, we&apos;ll update the date above and, where required by law, notify you directly.
        </p>
      </section>
      <Footer />
    </div>
  );
}
