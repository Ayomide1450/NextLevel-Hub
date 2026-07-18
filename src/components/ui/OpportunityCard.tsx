"use client";
import { useState } from "react";
import Link from "next/link";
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
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" loading="lazy" className="w-full h-36 sm:h-auto sm:w-32 object-cover flex-shrink-0" />
      ) : (
        <div
          aria-hidden="true"
          className="w-full h-20 sm:h-auto sm:w-32 flex-shrink-0"
          style={{ background: "linear-gradient(135deg, #12203B, #1a2d52)" }}
        />
      )}
      <div className="flex-1 p-5 min-w-0">
        <h4 className="text-base font-semibold text-ink mb-1.5">{title}</h4>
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
        <div className="flex gap-2 mt-1">
          <button
            aria-label="Save opportunity"
            onClick={toggleSave}
            disabled={pending}
            className="w-[30px] h-[30px] rounded-lg border-[1.5px] border-line-2 flex items-center justify-center flex-shrink-0"
          >
            <Bookmark size={14} className={saved ? "fill-gold stroke-gold-deep" : "stroke-ink fill-none"} />
          </button>
          <Link href={`/app/opportunities/${id}`} className="flex-1 text-center bg-ink text-white rounded-lg py-1.5 text-[12.5px] font-semibold whitespace-nowrap">
            View
          </Link>
        </div>
      </div>
    </article>
  );
}
