"use client";
import { useState } from "react";
import Link from "next/link";
import { Bookmark } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import OpportunityImage from "@/components/ui/OpportunityImage";
import { boardStatus, closesLabel, STATUS_STYLES } from "@/lib/deadline-status";

/**
 * Full-image grid card for the logged-in Opportunities page — same visual
 * language as the public /opportunities listing (big top image, status
 * badge, category label over a gradient wash) but with real save
 * functionality, which the public page's card doesn't need since visitors
 * there aren't signed in yet.
 *
 * The save button is a sibling of the image Link, not nested inside it —
 * both are absolutely positioned within the outer relatively-positioned
 * <article>, so the button visually sits on top of the image without ever
 * putting an interactive element inside another one.
 */
export default function OpportunityGridCard({
  id,
  title,
  organization,
  country,
  remote,
  categoryLabel,
  deadline,
  funding,
  imageUrl,
  savedDefault = false,
}: {
  id: string;
  title: string;
  organization: string;
  country: string | null;
  remote: boolean;
  categoryLabel: string;
  deadline: Date | null;
  funding: string | null;
  imageUrl: string | null;
  savedDefault?: boolean;
}) {
  const [saved, setSaved] = useState(savedDefault);
  const [pending, setPending] = useState(false);
  const status = boardStatus(deadline);
  const s = STATUS_STYLES[status];
  const reduceMotion = useReducedMotion();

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
      setSaved(prev); // revert on failure
    } finally {
      setPending(false);
    }
  }

  return (
    <motion.article
      className="group relative bg-white border border-line rounded-2xl overflow-hidden hover:border-ink hover:shadow-[0_20px_40px_-24px_rgba(18,32,59,0.25)] transition"
      whileHover={reduceMotion ? undefined : { y: -4 }}
      transition={{ type: "spring", stiffness: 300, damping: 24 }}
    >
      <Link href={`/app/opportunities/${id}`} className="block">
        <div className="relative w-full aspect-[16/9]">
          <OpportunityImage
            imageUrl={imageUrl}
            title={title}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover group-hover:scale-[1.03] transition duration-300"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
          <span className={`absolute top-3 left-3 font-mono text-[10.5px] font-semibold px-2.5 py-1 rounded-md ${s.badgeClass}`}>
            {s.label}
          </span>
          <span className="absolute bottom-3 left-3 font-mono text-[10.5px] font-semibold text-white uppercase tracking-wide">
            {categoryLabel}
          </span>
        </div>
        <div className="p-5">
          <h3 className="text-base font-semibold text-ink mb-1.5 group-hover:text-teal transition-colors">{title}</h3>
          <div className="text-[12.5px] text-ink/65 mb-3">
            {organization}
            {country ? ` · ${country}` : remote ? " · Remote" : ""}
          </div>
          <div className="flex items-center justify-between gap-2">
            {funding ? (
              <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md bg-muted text-ink/65 truncate">{funding}</span>
            ) : (
              <span />
            )}
            <span className="font-mono text-xs text-ink/65 ml-auto whitespace-nowrap">{deadline ? `Closes in ${closesLabel(deadline)}` : "No deadline"}</span>
          </div>
        </div>
      </Link>

      <motion.button
        aria-label={saved ? "Remove from saved" : "Save opportunity"}
        onClick={toggleSave}
        disabled={pending}
        whileTap={reduceMotion ? undefined : { scale: 0.85 }}
        className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/90 flex items-center justify-center text-ink/60 hover:text-ink transition overflow-hidden"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={saved ? "saved" : "unsaved"}
            initial={reduceMotion ? undefined : { scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={reduceMotion ? undefined : { scale: 0.4, opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 22 }}
            className="flex"
          >
            <Bookmark size={14} className={saved ? "fill-gold stroke-gold-deep" : "fill-none"} />
          </motion.span>
        </AnimatePresence>
      </motion.button>
    </motion.article>
  );
}
