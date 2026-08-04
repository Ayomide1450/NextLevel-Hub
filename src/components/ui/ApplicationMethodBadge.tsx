import { Building2, ExternalLink } from "lucide-react";

/**
 * Shared internal/external indicator — the one place this branch lives, so
 * ApplicationCard and ApplicationListView never duplicate the condition.
 * "Withdrawn" is a separate, orthogonal flag (Application.withdrawnAt) layered
 * on top of status per the schema, not a status itself, so it renders as its
 * own tag alongside the method badge rather than replacing it.
 */
export default function ApplicationMethodBadge({
  applicationMethod,
  withdrawn = false,
  className = "",
}: {
  applicationMethod: string;
  withdrawn?: boolean;
  className?: string;
}) {
  const isInternal = applicationMethod === "INTERNAL";
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-ink/50">
        {isInternal ? <Building2 size={11} /> : <ExternalLink size={11} />}
        {isInternal ? "On NextLevel Hub" : "Applied externally"}
      </span>
      {withdrawn && (
        <span className="text-[10.5px] font-semibold text-coral bg-coral/10 px-1.5 py-0.5 rounded">Withdrawn</span>
      )}
    </span>
  );
}
