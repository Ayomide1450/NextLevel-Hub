import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { uploadApplicationDocument, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { notifyDocumentUploaded } from "@/lib/application-notify";
import { FileValidationError } from "@/lib/file-signature";

// POST /api/applications/[id]/document-request/[requestId]/upload —
// multipart/form-data with a "file" field. Candidate's own application only.
export async function POST(request: Request, { params }: { params: Promise<{ id: string; requestId: string }> }) {
  const { id, requestId } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isStorageConfigured()) {
    return NextResponse.json({ error: "File uploads aren't configured yet." }, { status: 503 });
  }

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { title: true, submittedBy: true } }, user: { select: { name: true, email: true } } },
  });
  if (!application || application.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const documentRequest = await prisma.documentRequest.findUnique({ where: { id: requestId } });
  if (!documentRequest || documentRequest.applicationId !== id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  try {
    const storagePath = await uploadApplicationDocument(id, file);
    const updated = await prisma.documentRequest.update({
      where: { id: requestId },
      data: { status: "UPLOADED", fileUrl: storagePath, uploadedAt: new Date() },
    });

    if (application.opportunity.submittedBy) {
      notifyDocumentUploaded(
        application.opportunity.submittedBy,
        application.user.name || application.user.email,
        application.opportunity.title,
        documentRequest.label,
        id
      ).catch(() => {});
    }

    return NextResponse.json({ documentRequest: updated });
  } catch (err) {
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : "Upload failed." }, { status: 500 });
  }
}
