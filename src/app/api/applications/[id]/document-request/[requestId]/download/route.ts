import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicationDocumentSignedUrl } from "@/lib/supabase";

// GET /api/applications/[id]/document-request/[requestId]/download — a
// fresh signed URL for the uploaded file, same short-lived-link pattern as
// resumes/contact attachments. Candidate or the owning recruiter only.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; requestId: string }> }) {
  const { id, requestId } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    select: { userId: true, opportunity: { select: { submittedBy: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (application.userId !== userId && application.opportunity.submittedBy !== userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const documentRequest = await prisma.documentRequest.findUnique({ where: { id: requestId } });
  if (!documentRequest || documentRequest.applicationId !== id || !documentRequest.fileUrl) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const signedUrl = await getApplicationDocumentSignedUrl(documentRequest.fileUrl);
  return NextResponse.json({ signedUrl });
}
