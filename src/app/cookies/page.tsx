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
          NextLevel Hub does not display ads or use third-party advertising trackers of any kind. Every cookie
          below exists to make the site actually work.
        </div>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Cookies we use</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-2">
          <li><strong>Session cookie</strong> — keeps you logged in. Without it, you&apos;d need to sign in on every page.</li>
          <li><strong>Device recognition cookie</strong> — a long-lived, non-identifying cookie that lets us recognize a browser you&apos;ve used before, so we don&apos;t ask for a new-device verification code every single time you log in from your own computer.</li>
          <li><strong>CAPTCHA cookie</strong> (Cloudflare Turnstile) — set only on signup pages, to help tell real signups from bots.</li>
        </ul>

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
