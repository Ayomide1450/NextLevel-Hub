import { Star, BadgeCheck } from "lucide-react";

type Testimonial = {
  quote: string;
  who: string;
  role: string;
  rating: number; // 1-5
  verified?: boolean;
};

function initials(name: string): string {
  return name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

function TestimonialCard({ t }: { t: Testimonial }) {
  return (
    <div className="shrink-0 w-[340px] bg-white/70 backdrop-blur-md border border-white/60 rounded-2xl p-6 shadow-[0_8px_30px_-12px_rgba(18,32,59,0.12)]">
      <div className="flex gap-0.5 mb-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Star key={i} size={14} className={i < t.rating ? "fill-gold text-gold" : "text-line-2"} />
        ))}
      </div>
      <p className="text-[14.5px] text-ink leading-relaxed mb-5">&ldquo;{t.quote}&rdquo;</p>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-ink text-white flex items-center justify-center font-mono text-xs font-semibold shrink-0">
          {initials(t.who)}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-ink text-sm truncate">{t.who}</span>
            {t.verified && <BadgeCheck size={14} className="text-teal shrink-0" />}
          </div>
          <div className="text-ink/50 text-xs truncate">{t.role}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * Infinite auto-scrolling marquee — the array is rendered twice back-to-back
 * and the CSS animation translates exactly -50% (see .animate-marquee in
 * globals.css), so the loop point is invisible: as the first copy scrolls
 * fully offscreen, the second copy is in the exact same position, making it
 * look like it never stops. Pausing on hover is also pure CSS
 * (.marquee-paused:hover) — no JS state needed for either behavior.
 */
export default function TestimonialCarousel({ testimonials }: { testimonials: Testimonial[] }) {
  return (
    <div className="marquee-paused relative overflow-hidden" style={{
      maskImage: "linear-gradient(to right, transparent, black 5%, black 95%, transparent)",
      WebkitMaskImage: "linear-gradient(to right, transparent, black 5%, black 95%, transparent)",
    }}>
      <div className="animate-marquee flex gap-5 w-max">
        {[...testimonials, ...testimonials].map((t, i) => (
          <TestimonialCard key={i} t={t} />
        ))}
      </div>
    </div>
  );
}
