"use client";
import { useRouter } from "next/navigation";
import { startExternalApply } from "@/lib/external-apply-prompt";

// The tracked external-apply CTA used by BOTH detail pages (the /app zone
// and the public page). Replaces the bare <a href> tags that used to render
// here — those bypassed Application creation, the outbound-click counter,
// AND the "Did you apply?" prompt arming entirely. Keeps a real href so the
// link still works if JS never hydrates; the click handler preventDefaults
// and routes through startExternalApply instead.
export default function ExternalApplyButton({
  opportunityId,
  applyUrl,
  className,
}: {
  opportunityId: string;
  applyUrl: string;
  className?: string;
}) {
  const router = useRouter();

  async function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    await startExternalApply({
      opportunityId,
      applyUrl,
      onUnauthorized: () => router.push("/login"),
    });
  }

  return (
    <a
      href={applyUrl}
      target="_blank"
      rel="noreferrer"
      className={className}
      onClick={handleClick}
    >
      Visit Official Website →
    </a>
  );
}
