"use client";
import { useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import EmailField from "@/components/ui/EmailField";
import { Twitter, Linkedin, Instagram } from "lucide-react";

const SOCIALS = [
  { label: "Twitter / X", href: "https://twitter.com/nextlevelhub", icon: Twitter },
  { label: "LinkedIn", href: "https://linkedin.com/company/nextlevelhub", icon: Linkedin },
  { label: "Instagram", href: "https://instagram.com/nextlevelhub", icon: Instagram },
];

export default function ContactPage() {
  const [form, setForm] = useState({ name: "", email: "", subject: "", category: "GENERAL", message: "" });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <Navbar />
      <main>
      <section className="max-w-[560px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Contact</div>
        <h1 className="font-display text-[28px] sm:text-[36px] text-ink font-semibold mt-3 mb-3">Get in touch.</h1>
        <p className="text-ink/65 text-sm mb-8">
          Prefer social? Find us here — or use the form below and our team will get back to you.
        </p>

        <div className="flex gap-3 mb-10">
          {SOCIALS.map((s) => (
            <a
              key={s.label}
              href={s.href}
              target="_blank"
              rel="noreferrer"
              aria-label={s.label}
              className="w-10 h-10 rounded-xl border border-line flex items-center justify-center text-ink/65 hover:text-ink hover:border-ink transition"
            >
              <s.icon size={18} />
            </a>
          ))}
        </div>

        {done ? (
          <div className="bg-teal/10 border border-teal/30 text-ink rounded-2xl p-6 text-sm">
            Thanks — we&apos;ve got your message and will get back to you soon.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && <div className="bg-coral/10 border border-coral/30 text-coral text-sm rounded-lg px-3.5 py-2.5">{error}</div>}
            <input
              placeholder="Your name"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
            <EmailField id="contact-email" name="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="Email" />
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                placeholder="Subject"
                required
                value={form.subject}
                onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
              />
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
              >
                <option value="GENERAL">General inquiry</option>
                <option value="ACCOUNT">Account / login issue</option>
                <option value="BUG">Report a bug</option>
                <option value="PAYMENT">Payment support</option>
                <option value="PARTNERSHIP">Partnership / business</option>
              </select>
            </div>
            <textarea
              placeholder="Message"
              required
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm min-h-[140px]"
            />
            <button type="submit" disabled={loading} className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60">
              {loading ? "Sending..." : "Send message"}
            </button>
          </form>
        )}
      </section>
      </main>
      <Footer />
    </div>
  );
}
