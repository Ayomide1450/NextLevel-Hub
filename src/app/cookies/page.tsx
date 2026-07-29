import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function CookiesPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">Cookie Policy</h1>
        <p className="text-ink/65 text-sm mb-8">Last updated: July 2026</p>

        <div className="bg-gold/10 border border-gold/30 rounded-xl p-4 text-sm text-ink/70 mb-8">
          NextLevel Hub does not display ads or use third-party advertising trackers of any kind, and never sells
          cookie/browsing data. We do use optional analytics and error-diagnostic tooling, listed below — both stay
          off entirely unless you accept them in the cookie banner.
        </div>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Essential cookies (always on)</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-2">
          <li><strong>Session cookie</strong> — keeps you logged in. Without it, you&apos;d need to sign in on every page.</li>
          <li><strong>Device recognition cookie</strong> — a long-lived, non-identifying cookie that lets us recognize a browser you&apos;ve used before, so we don&apos;t ask for a new-device verification code every single time you log in from your own computer.</li>
          <li><strong>CAPTCHA cookie</strong> (Cloudflare Turnstile) — set only on signup pages, to help tell real signups from bots.</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Optional — only if you accept the cookie banner</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-2">
          <li><strong>PostHog</strong> — product analytics (which pages get used, general navigation patterns). No advertising, no cross-site tracking, no data sold to anyone.</li>
          <li><strong>Session replay (self-hosted)</strong> — records a short DOM/interaction recording, but only for a visit where something actually goes wrong (an error, or repeated frustrated clicking) — not on ordinary visits. Anything you type into a form field is never captured, only that a field was interacted with. Kept 30 days, then automatically deleted.</li>
          <li><strong>Sentry</strong> — crash/error reporting so we know when something breaks. Captures technical error details, not your browsing behavior.</li>
        </ul>
        <p className="text-ink/70 text-[15px] leading-7 mt-2">
          Rejecting these has no effect on how the site works for you — they exist purely to help us find and fix problems.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">What we don&apos;t do</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li>No advertising or ad-retargeting cookies</li>
          <li>No cross-site tracking pixels</li>
          <li>No selling of cookie/browsing data to third parties</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Managing cookies</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Every browser lets you view, block, or delete cookies in its settings. Since our cookies are what
          keep you logged in and recognize your device, blocking them means you&apos;ll need to log in more often
          and may see the new-device verification step more frequently — but the site will still work.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Contact</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Questions about our cookie use? Reach us through the <a href="/contact" className="text-teal font-semibold">contact page</a>.
        </p>
      </section>
      </main>
      <Footer />
    </div>
  );
}
