import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function PrivacyPolicyPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">Privacy Policy</h1>
        <p className="text-ink/65 text-sm mb-8">Last updated: December 2026</p>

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
          <li>Payment data: if you subscribe to Premium, payments are processed entirely by Paystack or NOWPayments — we never see or store your card details ourselves</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">If you take an AI interview or an assessment</h2>
        <p className="text-ink/70 text-[15px] leading-7 mb-2">
          A company may invite you to a first-round AI interview or a timed assessment. You do not need a
          NextLevel Hub account for either, and you are told what is collected on the screen before you
          begin. This is what happens:
        </p>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>
            <strong>We do record and store your interview.</strong> Your spoken answers are recorded as
            audio and, for interviews a company reviews, as video. The recordings are stored in our own
            private storage and are shared with the company that invited you, together with a written
            transcript and AI-generated notes.
          </li>
          <li>
            Your audio is sent to <strong>Groq</strong> to be transcribed into text, and the transcript is
            sent to an AI provider (see the list below) to generate the interview questions and the written
            assessment. Realtime interviews run as a live audio conversation with <strong>Google Gemini</strong>,
            which your browser connects to directly.
          </li>
          <li>
            <strong>Assessments and interviews record integrity context:</strong> how long each answer took,
            whether you left the page or switched tabs, whether text was pasted in, and — only if you grant
            camera access — whether you appeared to be present. This is reported to the company as
            observational context, never as an accusation, and there is no &quot;cheating&quot; verdict.
          </li>
          <li>
            <strong>AI assists, people decide.</strong> Written answers may receive an AI-suggested score,
            but it is only a suggestion: your final assessment score is recorded only when a human reviewer
            at the company sets it. No hiring decision is made automatically by us. The work-style
            questionnaire is never scored at all.
          </li>
          <li>
            If something goes wrong technically during an interview, you can report it from inside the
            interview screen, and that report is shown to the company above your results.
          </li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">How long we keep it</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>
            <strong>Interview video and audio recordings: 180 days</strong>, after which they are
            automatically deleted from storage. The transcript, scores and written report are kept, so an
            older interview shows as &quot;recordings expired&quot; rather than disappearing.
          </li>
          <li>Diagnostic session replays: 30 days, then automatically deleted</li>
          <li>Account, profile and application data: for as long as your account exists. Deleting your account from Settings removes it</li>
          <li>Interview invites and assessment records belonging to a company are kept for their hiring records; contact us if you want yours removed</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">How we use it</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>To match you with relevant opportunities and let recruiters review candidates who apply to their postings</li>
          <li>To power AI features — resume feedback, cover letters, the career coach, AI-assisted support chat, AI interviews, and generating assessment questions. Your input for these is sent to one of our AI providers (listed below) to generate a response. We do not permit them to use it to train their models</li>
          <li>To detect and prevent account security issues: unusual logins, repeated failed attempts, and abuse patterns</li>
          <li>To send account-related emails: verification, password resets, security alerts, and — only if you subscribe — payment receipts</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Who we share it with</h2>
        <p className="text-ink/70 text-[15px] leading-7 mb-2">We don&apos;t sell your data. We use these services to actually run the platform:</p>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li><strong>Google / LinkedIn</strong> — if you choose to sign in with them</li>
          <li><strong>Paystack</strong> and <strong>NOWPayments</strong> — for processing Premium payments (card and cryptocurrency respectively)</li>
          <li>
            <strong>AI providers</strong> — our AI features send your input to whichever of these is
            available at the time, in this order: <strong>Groq</strong>, <strong>Google (Gemini)</strong>,{" "}
            <strong>Cerebras</strong>, <strong>Cloudflare Workers AI</strong>, <strong>OpenRouter</strong>,{" "}
            <strong>Mistral</strong>. Groq additionally transcribes interview audio into text and generates
            the interviewer&apos;s spoken voice; Google additionally powers realtime interviews and the
            matching that recommends opportunities to you
          </li>
          <li><strong>Tavily</strong> — powers live web search used only by our admin team when sourcing opportunity listings, not connected to your personal data</li>
          <li><strong>Resend</strong> and <strong>Amazon SES</strong> — send our emails and tell us whether they were delivered</li>
          <li><strong>Supabase</strong> — hosts our database, any files you upload (resume, profile photo), and interview recordings, in private storage reachable only through a short-lived signed link</li>
          <li><strong>Vercel</strong> — hosts and serves the application itself</li>
          <li><strong>Daily.co</strong> — powers live video calls between candidates and recruiters (the final-interview stage), if you take part in one; those calls are not recorded by us. This is separate from the AI interview described above, which <em>is</em> recorded</li>
          <li><strong>PostHog</strong> — product analytics, only if you accept it in the cookie banner (see our <a href="/cookies" className="text-teal font-semibold">Cookie Policy</a>)</li>
          <li><strong>Sentry</strong> — error/crash reporting, only if you accept it in the cookie banner</li>
          <li><strong>Self-hosted session replay</strong> — our own diagnostic recording, only if you accept it in the cookie banner, and only captured for a visit where something actually goes wrong</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Your rights</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>You can view and edit most of your profile information directly in Settings</li>
          <li>You can delete your account at any time from Settings — this permanently removes your account and profile data</li>
          <li>You can request a copy of your data, or ask us to correct or delete specific information, by contacting us (see below)</li>
          <li>
            If you took an AI interview or assessment without a NextLevel Hub account, you have the same
            rights — contact us with the email address the invitation was sent to, and you can ask for a
            copy of your transcript and report, or ask us to delete your recordings before the 180 days are up
          </li>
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
