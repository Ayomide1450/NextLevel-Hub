import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function PrivacyPolicyPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">Privacy Policy</h1>
        <p className="text-ink/65 text-sm mb-8">Last updated: July 2026</p>

        <div className="bg-gold/10 border border-gold/30 rounded-xl p-4 text-sm text-ink/70 mb-8">
          This policy describes, in plain language, what NextLevel Hub actually collects and why. NextLevel
          Hub is used by people worldwide, so requirements differ by region (GDPR in the EU/UK, NDPR in
          Nigeria, CCPA in California, and others). This is a strong, accurate starting point reflecting our
          real functionality — it is not a substitute for review by a lawyer familiar with data protection
          law in the specific countries you operate in.
        </div>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">What we collect</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>Account info: name, email, and password (stored as a one-way hash, never in plain text)</li>
          <li>Profile info you choose to add: country, education level, career interests, gender, phone, a profile photo, your resume file</li>
          <li>For recruiters: company name and job postings you submit</li>
          <li>Content you generate: AI resume feedback, cover letters, career coach conversations, and any live support chat messages</li>
          <li>Usage data: which opportunities you view/save/apply to, login timestamps, device information used for account security (see Cookies below)</li>
          <li>Payment data: if you subscribe to Premium, payments are processed entirely by Paystack — we never see or store your card details ourselves</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">How we use it</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>To match you with relevant opportunities and let recruiters review candidates who apply to their postings</li>
          <li>To power AI features (resume feedback, cover letters, the career coach, and AI-assisted support chat) — your input for these is sent to our AI provider (Groq) to generate a response, and is not used to train their models beyond standard processing</li>
          <li>To detect and prevent account security issues: unusual logins, repeated failed attempts, and abuse patterns</li>
          <li>To send account-related emails: verification, password resets, security alerts, and — only if you subscribe — payment receipts</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Who we share it with</h2>
        <p className="text-ink/70 text-[15px] leading-7 mb-2">We don&apos;t sell your data. We use these services to actually run the platform:</p>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li><strong>Google / LinkedIn</strong> — if you choose to sign in with them</li>
          <li><strong>Paystack</strong> — for processing Premium subscription payments</li>
          <li><strong>Groq</strong> — powers our AI features (resume feedback, cover letters, career coach)</li>
          <li><strong>Tavily</strong> — powers live web search used only by our admin team when sourcing opportunity listings, not connected to your personal data</li>
          <li><strong>Resend</strong> — sends our account emails</li>
          <li><strong>Supabase</strong> — hosts our database and any files you upload (resume, profile photo)</li>
          <li><strong>Jitsi Meet</strong> (public server) — powers video interviews between candidates and recruiters, if you participate in one; we don&apos;t record or store the video/audio ourselves</li>
          <li><strong>PostHog</strong> — product analytics, only if you accept it in the cookie banner (see our <a href="/cookies" className="text-teal font-semibold">Cookie Policy</a>)</li>
          <li><strong>Sentry</strong> — error/crash reporting, only if you accept it in the cookie banner</li>
          <li><strong>Self-hosted session replay</strong> — our own diagnostic recording, only if you accept it in the cookie banner, and only captured for a visit where something actually goes wrong</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Your rights</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>You can view and edit most of your profile information directly in Settings</li>
          <li>You can delete your account at any time from Settings — this permanently removes your account and profile data</li>
          <li>You can request a copy of your data, or ask us to correct or delete specific information, by contacting us (see below)</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Children</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          NextLevel Hub is not directed at children under 16. We don&apos;t knowingly collect data from anyone under that age.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Changes to this policy</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          If we make a material change, we&apos;ll update the date at the top of this page and, for significant changes, notify you by email.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Contact</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Questions about this policy or your data? Reach us through the <a href="/contact" className="text-teal font-semibold">contact page</a>.
        </p>
      </section>
      </main>
      <Footer />
    </div>
  );
}
