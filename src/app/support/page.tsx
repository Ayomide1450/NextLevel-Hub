"use client";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Search, UserCircle, Send, CreditCard, FileText, Briefcase, Wrench, ChevronDown } from "lucide-react";

type Question = { q: string; a: ReactNode };
type Category = { title: string; icon: typeof UserCircle; questions: Question[] };

// Every answer here reflects how the feature actually behaves in this
// codebase (see lib/pricing.ts, lib/usage.ts, lib/device-trust.ts,
// lib/credentials-auth.ts, api/recruiter/verify-company, etc.) — not
// generic SaaS boilerplate. Keep it that way when this drifts from the code.
const CATEGORIES: Category[] = [
  {
    title: "Account & Login",
    icon: UserCircle,
    questions: [
      {
        q: "How do I verify my email address?",
        a: (
          <>
            After signing up, we email you a verification link. You need to actually click the confirm button on
            that page — simply opening the email doesn&apos;t verify anything, since some email apps automatically
            preview every link before you even read the message. Didn&apos;t get it, or did the link expire? You
            can request a new one from the login page; links are valid for 24 hours.
          </>
        ),
      },
      {
        q: "Why is it asking me for a code from a new device?",
        a: (
          <>
            We recognize the browser you normally sign in from. The first time you log in from a different one — a
            new phone, a different browser, or after clearing your cookies — we pause the login and email a
            6-digit code to confirm it&apos;s really you. Once verified, that device stays trusted for 60 days. If
            you get this prompt and didn&apos;t just try to log in yourself, change your password right away.
          </>
        ),
      },
      {
        q: "Why was my account temporarily locked?",
        a: (
          <>
            After 5 incorrect password attempts, your account locks automatically for 15 minutes — no admin
            action needed, it clears itself. If your account gets locked a second time, we&apos;ll require a
            password reset the next time you log in, since a repeat lockout usually means either you&apos;ve
            genuinely forgotten your password or someone else is trying to guess it.
          </>
        ),
      },
      {
        q: "What are the password requirements?",
        a: (
          <>
            At least 8 characters, including one uppercase letter, one lowercase letter, one number, and one
            symbol (like ! @ # or $). This is checked as you type and enforced again on our end, so it can&apos;t
            be skipped.
          </>
        ),
      },
      {
        q: "How do I turn on two-factor authentication (2FA)?",
        a: (
          <>
            From <Link href="/app/settings" className="font-semibold text-ink underline underline-offset-2">Settings</Link>, turn on 2FA and scan the QR code with any authenticator app — Google
            Authenticator, Authy, 1Password, and similar apps all work, since we use the same standard (TOTP) they
            all support. After that, logging in requires your password plus a fresh 6-digit code from the app.
          </>
        ),
      },
      {
        q: "How do I sign out of every device at once?",
        a: (
          <>
            <Link href="/app/settings" className="font-semibold text-ink underline underline-offset-2">Settings</Link> has a &quot;Log out everywhere&quot; button. One click invalidates every active session, on
            every device — including the one you&apos;re using right now. Use it immediately after changing your
            password if you think your account may have been accessed by someone else.
          </>
        ),
      },
      {
        q: "Can one account be both a candidate account and a recruiter account?",
        a: (
          <>
            No — your account role (regular user or recruiter) lives on the same account, not as separate logins,
            so it&apos;s one or the other. If you need to browse opportunities as a candidate and also post jobs as
            a recruiter, use two separate email addresses for the two accounts.
          </>
        ),
      },
      {
        q: "How do I download or delete my account data?",
        a: (
          <>
            <Link href="/app/settings" className="font-semibold text-ink underline underline-offset-2">Settings</Link> has a &quot;Download my data&quot; option that exports your full profile, applications, saved
            opportunities, cover letters, and built resume as a file you can keep. There&apos;s also a
            &quot;Delete account&quot; option in the same place — this is immediate and permanent and removes
            everything tied to your account, so use it only once you&apos;re sure.
          </>
        ),
      },
    ],
  },
  {
    title: "Applying to Opportunities",
    icon: Send,
    questions: [
      {
        q: 'What\'s the difference between "Apply externally" and applying on NextLevel Hub?',
        a: (
          <>
            Some opportunities are External — you&apos;re sent to the organization&apos;s own website to actually
            submit your application, and we just track that you applied. Others are Internal — you fill in your
            application (and any screening questions) directly on NextLevel Hub, and the recruiter reviews it
            here, in-platform, with no redirect involved.
          </>
        ),
      },
      {
        q: "Can I apply to the same opportunity more than once?",
        a: (
          <>
            Applying again updates your existing application rather than creating a duplicate — our system
            prevents more than one application per person, per opportunity, at the database level. If you want to
            change something (like your notes or screening answers), just apply again with the update.
          </>
        ),
      },
      {
        q: "Why can't I apply to a listing I found?",
        a: (
          <>
            Only opportunities currently marked as open (&quot;Published&quot;) accept applications. If a listing
            has closed, been pulled, or is still pending review, applying to it is blocked — check the status
            badge on the listing for details.
          </>
        ),
      },
      {
        q: "What are screening questions?",
        a: (
          <>
            For Internal opportunities, the recruiter can attach a short set of questions specific to that
            listing. You&apos;ll answer them right on the application page, and the recruiter sees your answers
            alongside your application when reviewing candidates — they&apos;re not used for External listings.
          </>
        ),
      },
      {
        q: "What's the difference between Saved and Applications?",
        a: (
          <>
            Saved is your bookmark list — opportunities you want to come back to, organizable into folders, with
            no commitment implied. Applications is your actual tracker, moving through stages (Interested →
            Preparing → Applied → Interview → Offer, and so on) as you progress with each one.
          </>
        ),
      },
      {
        q: "What do Saved Searches do?",
        a: (
          <>
            A Saved Search remembers a specific filter combination (like a keyword plus a category) so you can
            rerun it in one click from your dashboard, instead of resetting the filters every time. It&apos;s a
            shortcut, not an alert — it won&apos;t email you when new matches appear.
          </>
        ),
      },
    ],
  },
  {
    title: "Premium & Payments",
    icon: CreditCard,
    questions: [
      {
        q: "What does Premium unlock, and what's the free-plan limit?",
        a: (
          <>
            On the Free plan, AI features reset every 24 hours: 3 Resume Studio analyses, 5 cover letters, and 10
            AI Coach messages per day. Premium removes all three limits entirely — unlimited Resume Studio, Cover
            Letter Generator, and AI Coach, with no daily reset to wait for.
          </>
        ),
      },
      {
        q: "What are the Premium pricing tiers?",
        a: (
          <>
            Monthly is ₦5,000 (or $3.60 for USD/crypto payers). Quarterly is ₦12,500 ($9.00) — about 17% cheaper per
            month than paying monthly. Yearly is ₦45,000 ($32.40) — 25% off, the best per-month rate. Full details on
            the <Link href="/pricing" className="font-semibold text-ink underline underline-offset-2">Pricing</Link> page.
          </>
        ),
      },
      {
        q: "What payment methods are supported?",
        a: (
          <>
            Paystack for Naira payments (cards, bank transfer, etc.), and NOWPayments for crypto or other
            international/USD payments. Pick whichever is easier for you at checkout — both grant the same
            Premium access.
          </>
        ),
      },
      {
        q: "Do I need to cancel Premium?",
        a: (
          <>
            No. Premium isn&apos;t a subscription that renews automatically — it&apos;s a one-time payment for the
            period you chose (month, quarter, or year), and it simply expires on that date. There&apos;s nothing
            to cancel, and you won&apos;t be charged again unless you choose to renew.
          </>
        ),
      },
      {
        q: "Where can I see my payment history?",
        a: (
          <>
            Your <Link href="/app/billing" className="font-semibold text-ink underline underline-offset-2">Billing</Link> page lists every payment you&apos;ve made, with the date, plan, amount, provider,
            and status (Success, Pending, or Failed) for each one.
          </>
        ),
      },
      {
        q: "I paid but I'm still showing as Free — what do I do?",
        a: (
          <>
            Payments are usually confirmed within moments, but the confirmation can occasionally lag a few minutes
            behind your bank or payment provider. If your account still isn&apos;t showing Premium after that,{" "}
            <Link href="/contact" className="font-semibold text-ink underline underline-offset-2">contact support</Link> with the payment reference from your Billing page and we&apos;ll sort it out.
          </>
        ),
      },
    ],
  },
  {
    title: "Resume Tools",
    icon: FileText,
    questions: [
      {
        q: "How does the AI Resume Analyzer (Resume Studio) work?",
        a: (
          <>
            Paste your resume&apos;s text into Resume Studio and it returns an estimated ATS-compatibility score
            plus specific, section-by-section feedback (Summary, Experience, Skills, Formatting, Education) — and
            pulls out real skills it finds to add to your profile automatically. This currently works from pasted
            text, not an uploaded file; if you&apos;d rather keep an actual resume file on your profile, that&apos;s
            a separate upload (see below).
          </>
        ),
      },
      {
        q: "Can I upload a resume file, not just paste text?",
        a: (
          <>
            Yes — your profile can store an actual resume file (PDF, DOC, or DOCX, up to 5MB) separately from the
            Resume Studio analyzer above. Every upload is automatically scanned for malware before it&apos;s
            accepted.
          </>
        ),
      },
      {
        q: "What's the difference between Resume Studio and Resume Builder?",
        a: (
          <>
            Resume Studio reviews resume text you already have and scores it. Resume Builder is the opposite
            direction — it helps you build a resume from scratch, section by section, saved and editable in
            place, with a choice of three templates (Classic, Modern, Minimal).
          </>
        ),
      },
      {
        q: "How does the Cover Letter Generator work?",
        a: (
          <>
            Generate a tailored cover letter in your chosen tone, optionally linked to a specific opportunity so
            the letter can reference it directly — or generate a general-purpose one with no opportunity attached.
            Free accounts get 5 a day; Premium is unlimited.
          </>
        ),
      },
      {
        q: "What is the AI Coach, and how many messages do I get for free?",
        a: (
          <>
            The AI Coach is a chat you can use to ask career questions, get interview prep, or talk through your
            job search — it already knows your profile (education, skills, career interests) from your onboarding
            and resume analysis, so you don&apos;t need to re-explain your background before asking a question.
            Free accounts get 10 messages per day, on a rolling 24-hour basis; Premium removes the limit.
          </>
        ),
      },
      {
        q: "How does the AI mock interview work?",
        a: (
          <>
            From <Link href="/app/interviews/new" className="font-semibold text-ink underline underline-offset-2">Interviews</Link>, start a practice session for a role and industry you choose — it&apos;s a real
            spoken conversation with an AI interviewer, not a list of written questions. When it ends you get a
            scored report (per-answer feedback plus category sub-scores) and a full transcript you can revisit
            any time from your Interviews list. HR/general-screening interviews are available now; more interview
            types (technical, behavioural, case study, and more) are on the way.
          </>
        ),
      },
    ],
  },
  {
    title: "For Recruiters",
    icon: Briefcase,
    questions: [
      {
        q: "How does company verification work?",
        a: (
          <>
            From your recruiter dashboard, submit your CAC registration document along with your business details
            (nature of business, address, CAC number, and your role at the company). This goes to our review team
            as Pending; once approved, your account shows as a Verified company.
          </>
        ),
      },
      {
        q: "Do I need to be verified before I can post a job?",
        a: (
          <>
            No — you can submit a listing any time, verified or not. But every recruiter submission goes into a
            review queue and starts as Pending regardless, so nothing you post goes live without our team
            reviewing it first.
          </>
        ),
      },
      {
        q: "What's the difference between Internal and External applications for a job I post?",
        a: (
          <>
            External sends applicants to a link you provide (your own careers page or ATS) — we just point people
            there. Internal keeps applicants on NextLevel Hub: they apply directly through us, you can attach
            screening questions specific to the role, and you review every applicant from your recruiter
            dashboard.
          </>
        ),
      },
      {
        q: "How do I review applicants and schedule interviews?",
        a: (
          <>
            Your Applicants page lists everyone who&apos;s applied to each of your Internal listings, with their
            answers to any screening questions. From there you can message a candidate, move their status along
            your pipeline, and schedule an interview — which automatically creates a private video room you both
            join with a link, no separate software needed.
          </>
        ),
      },
    ],
  },
  {
    title: "Technical Issues",
    icon: Wrench,
    questions: [
      {
        q: "Why do I keep getting asked to verify a new device on every login?",
        a: (
          <>
            This usually means the device-recognition cookie isn&apos;t sticking around between visits — most
            often caused by private/incognito browsing, a cookie-blocking extension, or a browser set to
            auto-clear cookies. Allow cookies for nextlevelhub.xyz and the &quot;new device&quot; prompt should
            stop appearing once you&apos;ve verified it once.
          </>
        ),
      },
      {
        q: "What file types and sizes are accepted for uploads?",
        a: (
          <>
            Resumes accept PDF, DOC, or DOCX up to 5MB. Company verification documents and contact-form
            attachments accept PDF, JPG, or PNG, also up to 5MB. Every file is automatically scanned before
            it&apos;s accepted, so an upload can occasionally be rejected as a security precaution even if the
            file itself is legitimate — if that happens, try a different export of the same file.
          </>
        ),
      },
      {
        q: "Why is the whole site showing a maintenance message?",
        a: (
          <>
            We occasionally put the site into a short maintenance window for updates. This is temporary —
            please check back in a few minutes.
          </>
        ),
      },
      {
        q: "Why am I not receiving notification emails about new opportunities?",
        a: (
          <>
            Email notifications for new matching opportunities are opt-in — you need to turn them on in your
            notification settings and choose your categories first. Even once enabled, the default frequency is
            weekly digests, not instant, unless you specifically switch to daily or instant.
          </>
        ),
      },
      {
        q: "I found a bug — how do I report it?",
        a: (
          <>
            Use the <Link href="/contact" className="font-semibold text-ink underline underline-offset-2">Contact</Link> form and pick &quot;Report a bug&quot; as the category — include a screenshot if
            you can (there&apos;s an attachment option) and as much detail as possible about what you were doing
            when it happened. Our team looks at every report.
          </>
        ),
      },
    ],
  },
];

export default function SupportPage() {
  const [query, setQuery] = useState("");
  const isSearching = query.trim().length > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CATEGORIES;
    return CATEGORIES.map((cat) => ({
      ...cat,
      questions: cat.questions.filter((item) => {
        if (item.q.toLowerCase().includes(q)) return true;
        const text = typeof item.a === "string" ? item.a : extractText(item.a);
        return text.toLowerCase().includes(q);
      }),
    })).filter((cat) => cat.questions.length > 0);
  }, [query]);

  const totalMatches = filtered.reduce((sum, c) => sum + c.questions.length, 0);

  return (
    <div>
      <Navbar />
      <main>
        <section className="max-w-[820px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Support</div>
          <h1 className="font-display text-[28px] sm:text-[36px] text-ink font-semibold mt-3 mb-3">How can we help?</h1>
          <p className="text-ink/65 text-sm mb-8 max-w-[560px]">
            Answers to the most common questions about accounts, applications, Premium, and more. Can&apos;t find
            what you need? Reach out at the bottom of the page.
          </p>

          <div className="relative mb-8">
            <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink/40 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search for a topic — e.g. "password", "Premium", "upload"...'
              aria-label="Search help articles"
              className="w-full border-[1.5px] border-line-2 rounded-xl pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-ink transition-colors"
            />
          </div>

          {isSearching && (
            <p className="text-xs text-ink/40 mb-5">
              {totalMatches === 0
                ? `No matches for "${query}"`
                : `${totalMatches} matching question${totalMatches === 1 ? "" : "s"} for "${query}"`}
            </p>
          )}

          {filtered.length === 0 ? (
            <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/50 mb-10">
              Nothing matched &quot;{query}&quot; — try a different word, or{" "}
              <Link href="/contact" className="font-semibold text-ink underline underline-offset-2">contact us directly</Link>.
            </div>
          ) : (
            <div className="space-y-10">
              {filtered.map((cat) => (
                <div key={cat.title}>
                  <div className="flex items-center gap-2.5 mb-4">
                    <span className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center text-ink/70 flex-shrink-0">
                      <cat.icon size={16} />
                    </span>
                    <h2 className="font-display text-lg text-ink font-semibold">{cat.title}</h2>
                  </div>
                  <div className="space-y-2.5">
                    {cat.questions.map((item) => (
                      <details
                        key={item.q}
                        open={isSearching ? true : undefined}
                        className="group bg-white border border-line rounded-xl px-5 py-4 open:shadow-[0_4px_16px_-8px_rgba(18,32,59,0.12)]"
                      >
                        <summary className="cursor-pointer flex items-center justify-between gap-3 text-sm font-semibold text-ink list-none [&::-webkit-details-marker]:hidden">
                          {item.q}
                          <ChevronDown size={16} className="text-ink/40 flex-shrink-0 transition-transform duration-200 group-open:rotate-180" />
                        </summary>
                        <div className="text-[13.5px] text-ink/65 leading-relaxed mt-3 pt-3 border-t border-line">
                          {item.a}
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="bg-ink rounded-2xl p-10 text-center mt-14">
            <h2 className="font-display text-2xl text-white font-semibold mb-2">Still need help?</h2>
            <p className="text-white/60 text-sm mb-6">Our team typically replies within one business day.</p>
            <Link href="/contact" className="inline-block bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl hover:-translate-y-px transition-transform">
              Contact support
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

// Flattens a JSX answer node down to its plain text so the search box can
// match against it too, not just the question title.
function extractText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join(" ");
  if (typeof node === "object" && "props" in node) {
    return extractText((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}
