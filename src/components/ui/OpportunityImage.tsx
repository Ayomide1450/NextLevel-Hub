"use client";
import { useState } from "react";
import Image from "next/image";

/**
 * Renders an opportunity's image, falling back to the navy gradient
 * placeholder if the image fails to actually load — not just when
 * imageUrl is missing, but also when a URL that looked valid (real image
 * extension, passed our upload-time validation) still fails at fetch time
 * because the source site blocks Vercel's image optimizer, times out, or
 * has since gone offline. Validation at upload time catches the "someone
 * pasted a webpage link" mistake; this catches everything else — the two
 * are complementary, not redundant.
 */
export default function OpportunityImage({ imageUrl, title, sizes, className, priority }: { imageUrl: string | null; title: string; sizes: string; className?: string; priority?: boolean }) {
  const [failed, setFailed] = useState(false);

  if (!imageUrl || failed) {
    return <div aria-hidden="true" className="w-full h-full" style={{ background: "linear-gradient(135deg, #12203B, #1a2d52)" }} />;
  }

  return <Image src={imageUrl} alt={title} fill sizes={sizes} className={className} priority={priority} onError={() => setFailed(true)} />;
}
