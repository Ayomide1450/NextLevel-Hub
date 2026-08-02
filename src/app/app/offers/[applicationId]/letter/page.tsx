import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { formatSalaryRange } from "@/lib/salary";
import PrintButton from "@/components/ui/PrintButton";

// A clean, printable offer letter — "download" here means the browser's own
// print-to-PDF, not a generated PDF file. No PDF-generation library exists
// in this codebase yet, and adding one just for this felt like more new
// surface area than the feature actually needs; print-to-PDF is a completely
// standard pattern for exactly this kind of one-off formatted document.
export default async function OfferLetterPage({ params }: { params: Promise<{ applicationId: string }> }) {
  const { applicationId } = await params;
  const session = await auth();
  if (!session?.user?.id) notFound();

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { opportunity: { select: { title: true, organization: true } }, user: { select: { name: true, email: true } } },
  });
  if (!application || application.userId !== session.user.id) notFound();

  const offer = await prisma.offer.findFirst({ where: { applicationId }, orderBy: { createdAt: "desc" } });
  if (!offer) notFound();

  const salaryLabel = formatSalaryRange({ salaryMin: offer.amount, salaryMax: offer.amount, salaryCurrency: offer.currency, salaryPeriod: offer.period });

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-6 print:hidden">
        <PrintButton />
      </div>

      <div className="bg-white border border-line rounded-2xl p-10 print:border-0 print:p-0">
        <div className="mb-8">
          <h1 className="font-display text-2xl text-ink font-semibold">{application.opportunity.organization}</h1>
          <p className="text-sm text-ink/50 mt-1">{new Date(offer.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>
        </div>

        <p className="text-sm text-ink mb-4">Dear {application.user.name || "Candidate"},</p>
        <p className="text-sm text-ink/80 leading-relaxed mb-4">
          We are pleased to offer you the position of <strong>{application.opportunity.title}</strong> at{" "}
          <strong>{application.opportunity.organization}</strong>.
        </p>

        <div className="border-t border-b border-line-2 py-5 my-6 space-y-2.5 text-sm">
          {salaryLabel && (
            <div className="flex justify-between"><span className="text-ink/50">Compensation</span><span className="font-medium text-ink">{salaryLabel}</span></div>
          )}
          {offer.startDate && (
            <div className="flex justify-between"><span className="text-ink/50">Start date</span><span className="font-medium text-ink">{offer.startDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</span></div>
          )}
          <div className="flex justify-between"><span className="text-ink/50">Status</span><span className="font-medium text-ink">{offer.status.charAt(0) + offer.status.slice(1).toLowerCase()}</span></div>
        </div>

        {offer.terms && <p className="text-sm text-ink/80 leading-relaxed mb-4 whitespace-pre-line">{offer.terms}</p>}

        <p className="text-sm text-ink/80 leading-relaxed mt-6">
          We look forward to the possibility of you joining our team. Please respond to this offer through your NextLevel Hub application.
        </p>

        <p className="text-sm text-ink mt-8">Sincerely,<br />{application.opportunity.organization}</p>
      </div>
    </div>
  );
}
