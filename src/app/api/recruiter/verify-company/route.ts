import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { uploadResume, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { notifyAllAdmins } from "@/lib/admin-notify";

const MAX_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"];

// POST /api/recruiter/verify-company — multipart/form-data with a "file"
// field (the CAC registration document). Reuses the same storage upload
// path used for resumes — same bucket, same per-user isolation, just a
// different document type going through it.
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { role: true, name: true, email: true } });
  if (!user || user.role !== "RECRUITER") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isStorageConfigured()) {
    return NextResponse.json({ error: "File uploads aren't configured yet." }, { status: 503 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file provided." }, { status: 400 });
  if (!ALLOWED_TYPES.includes(file.type)) return NextResponse.json({ error: "Only PDF, JPG, or PNG are accepted." }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "File is too large — 5MB max." }, { status: 400 });

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  try {
    const storagePath = await uploadResume(session.user.id, file);
    await prisma.profile.update({
      where: { userId: session.user.id },
      data: { companyRegDocUrl: storagePath, verificationStatus: "PENDING" },
    });

    notifyAllAdmins(
      "New company verification submitted",
      `<p><strong>${user.name}</strong> (${user.email}) submitted a CAC document for company verification.</p>
       <p>Review it at /admin/company-verifications.</p>`
    ).catch(() => {});

    return NextResponse.json({ submitted: true });
  } catch (err) {
    console.error("CAC upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}
