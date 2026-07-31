"use client";
import { useState } from "react";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import EmailField from "@/components/ui/EmailField";
import { Twitter, Linkedin, Instagram, Paperclip, X } from "lucide-react";

const SOCIALS = [
  { label: "Twitter / X", href: "https://twitter.com/nextlevelhub", icon: Twitter },
  { label: "LinkedIn", href: "https://linkedin.com/company/nextlevelhub", icon: Linkedin },
  { label: "Instagram", href: "https://instagram.com/nextlevelhub", icon: Instagram },
];

export default function ContactPage() {
  const [form, setForm] = useState({ name: "", email: "", subject: "", category: "GENERAL", message: "" });
  const [attachment, setAttachment] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Attachment must be under 5MB.");
      e.target.value = "";
      return;
    }
    setError("");
    setAttachment(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const body = new FormData();
      body.append("name", form.name);
      body.append("email", form.email);
      body.append("subject", form.subject);
      body.append("category", form.category);
      body.append("message", form.message);
      if (attachment) body.append("attachment", attachment);

      const res = await fetch("/api/contact", { method: "POST", body });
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
            Thanks — your message has gone to our support team and you&apos;ll also get a confirmation email. We typically reply within one business day.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && <div role="alert" aria-live="polite" className="bg-coral/10 border border-coral/30 text-coral text-sm rounded-lg px-3.5 py-2.5">{error}</div>}
            <input
              aria-label="Your name"
              placeholder="Your name"
              required
              autoComplete="name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
            <EmailField id="contact-email" name="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="Email" />
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                aria-label="Subject"
                placeholder="Subject"
                required
                value={form.subject}
                onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
              />
              <select
                aria-label="Category"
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
              aria-label="Message"
              placeholder="Message"
              required
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm min-h-[140px]"
            />

            {attachment ? (
              <div className="flex items-center justify-between gap-2 border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm">
                <span className="flex items-center gap-2 text-ink/70 truncate">
                  <Paperclip size={15} className="shrink-0" />
                  <span className="truncate">{attachment.name}</span>
                </span>
                <button type="button" onClick={() => setAttachment(null)} aria-label="Remove attachment" className="text-ink/40 hover:text-ink shrink-0">
                  <X size={16} />
                </button>
              </div>
            ) : (
              <label className="flex items-center gap-2 border-[1.5px] border-dashed border-line-2 rounded-xl px-4 py-2.5 text-sm text-ink/50 cursor-pointer hover:border-ink/40 hover:text-ink/70 transition">
                <Paperclip size={15} />
                Attach a screenshot or file (optional, max 5MB)
                <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={handleFileSelect} className="hidden" />
              </label>
            )}

            <button type="submit" disabled={loading} className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60">
              {loading ? "Sending..." : "Send message"}
            </button>
            <p className="text-xs text-ink/40">
              Your message goes directly to our support team and is also logged for our records — we reply by email.
            </p>
          </form>
        )}
      </section>
      </main>
      <Footer />
    </div>
  );
}
