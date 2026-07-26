"use client";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Bookmark } from "lucide-react";

type Tag = { label: string; tone: "gold" | "teal" | "coral" };

const tagTone: Record<Tag["tone"], string> = {
  gold: "bg-gold/15 text-gold-deep",
  teal: "bg-teal/10 text-teal",
  coral: "bg-coral/10 text-coral",
};

export default function OpportunityCard({
  id,
  title,
  org,
  tags,
  closes,
  route,
  imageUrl,
  savedDefault = false,
}: {
  id: string;
  title: string;
  org: string;
  tags: Tag[];
  closes: string;
  route: string;
  imageUrl?: string | null;
  savedDefault?: boolean;
}) {
  const [saved, setSaved] = useState(savedDefault);
  const [pending, setPending] = useState(false);

  async function toggleSave() {
    setPending(true);
    const prev = saved;
    setSaved(!prev); // optimistic update
    try {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opportunityId: id }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setSaved(data.saved);
    } catch {
      setSaved(prev); // revert on failure (e.g. not logged in)
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="flex flex-col sm:flex-row bg-white border border-line rounded-2xl mb-3.5 overflow-hidden">
      {imageUrl ? (
        // Container is 16:9 on both breakpoints now — matching the shape
        // images actually come in (sharp crops AI-generated ones to exactly
        // this ratio) — so object-contain has little or nothing to letterbox
        // in the common case. It stays object-contain rather than cover so a
        // source image that ISN'T 16:9 gracefully adds a small bar instead of
        // cropping into edge content (a wide logo banner in particular),
        // rather than the old near-square desktop shape, which forced heavy
        // letterboxing on every single image regardless of its own ratio.
        // The same navy gradient used for the no-image fallback below fills
        // the container so any letterbox bars read as intentional, not broken.
        <div
          className="relative w-full aspect-[16/9] sm:w-[220px] sm:h-auto flex-shrink-0"
          style={{ background: "linear-gradient(135deg, #12203B, #1a2d52)" }}
        >
          <Image src={imageUrl} alt="" fill sizes="(max-width: 640px) 100vw, 220px" className="object-contain" />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="w-full aspect-[16/9] sm:w-[220px] sm:h-auto flex-shrink-0"
          style={{ background: "linear-gradient(135deg, #12203B, #1a2d52)" }}
        />
      )}
      <div className="flex-1 p-5 min-w-0">
        <Link href={`/app/opportunities/${id}`} className="block">
          <h4 className="text-base font-semibold text-ink mb-1.5 hover:text-teal transition-colors">{title}</h4>
        </Link>
        <div className="text-[12.5px] text-ink/50 mb-2.5">{org}</div>
        <div className="flex gap-1.5 flex-wrap">
          {tags.map((t) => (
            <span key={t.label} className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md ${tagTone[t.tone]}`}>
              {t.label}
            </span>
          ))}
        </div>
      </div>
      <div className="w-full sm:w-[170px] flex-shrink-0 bg-muted sm:border-l-2 border-t-2 sm:border-t-0 border-dashed border-line-2 p-4 flex sm:flex-col justify-between gap-3 relative">
        <div>
          <div className="font-mono text-[10px] uppercase text-ink/50">Closes</div>
          <div className="font-mono text-[13px] font-semibold text-ink mt-0.5">{closes}</div>
        </div>
        <div>
          <div className="font-mono text-[10px] uppercase text-ink/50">Route</div>
          <div className="font-mono text-[13px] font-semibold text-ink mt-0.5">{route}</div>
        </div>
        <button
          aria-label="Save opportunity"
          onClick={toggleSave}
          disabled={pending}
          className="w-[34px] h-[34px] rounded-lg border-[1.5px] border-line-2 flex items-center justify-center flex-shrink-0 self-start sm:self-auto"
        >
          <Bookmark size={15} className={saved ? "fill-gold stroke-gold-deep" : "stroke-ink fill-none"} />
        </button>
      </div>
    </article>
  );
}
