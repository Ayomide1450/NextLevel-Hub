import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function CookiePolicyPage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[720px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <h1 className="font-display text-[28px] sm:text-[32px] text-ink font-semibold mb-2">Cookie Policy</h1>
        <p className="text-ink/50 text-sm mb-8">Last updated: July 2026</p>

        <p className="text-ink/70 text-[15px] leading-7 mb-6">
          NextLevel Hub uses cookies sparingly — just enough to keep you signed in and the site working properly.
          We don&apos;t use cookies for advertising or third-party tracking.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">What we use</h2>
        <ul className="text-ink/70 text-[15px] leading-7 list-disc pl-5 space-y-1">
          <li><strong>Session cookie</strong> — keeps you logged in. Expires automatically after 8 hours of inactivity.</li>
          <li><strong>CSRF protection cookie</strong> — a security measure required by our login system to prevent cross-site request forgery.</li>
        </ul>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">What we don&apos;t use</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          No advertising cookies, no third-party analytics trackers, no cross-site tracking pixels.
        </p>

        <h2 className="font-display text-lg text-ink font-semibold mt-8 mb-2">Managing cookies</h2>
        <p className="text-ink/70 text-[15px] leading-7">
          Since our cookies are required for login to function, disabling them in your browser will prevent you
          from staying signed in. You can clear them at any time through your browser&apos;s settings.
        </p>
      </section>
      <Footer />
    </div>
  );
}
