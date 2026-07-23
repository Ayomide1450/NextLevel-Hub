import Link from "next/link";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export const metadata = { title: "Unsubscribed — NextLevel Hub" };

export default function NewsletterUnsubscribedPage() {
  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[480px] mx-auto px-8 py-24 text-center">
        <h1 className="font-display text-2xl text-ink font-semibold mb-3">You&apos;re unsubscribed</h1>
        <p className="text-ink/65 text-[15px] mb-6">
          You won&apos;t receive newsletter emails from NextLevel Hub anymore. If this was a mistake, you can
          always sign up again from the homepage.
        </p>
        <Link href="/" className="inline-block bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">
          Back to homepage
        </Link>
      </section>
      </main>
      <Footer />
    </div>
  );
}
