import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function ContactPage() {
  return (
    <div>
      <Navbar />
      <section className="max-w-[500px] mx-auto px-8 py-16">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Contact</div>
        <h1 className="font-display text-[36px] text-ink font-semibold mt-3 mb-8">Get in touch.</h1>
        <form className="space-y-3.5">
          <input placeholder="Your name" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          <input placeholder="Email" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          <textarea placeholder="Message" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm min-h-[140px]" />
          <button className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">Send message</button>
        </form>
      </section>
      <Footer />
    </div>
  );
}
