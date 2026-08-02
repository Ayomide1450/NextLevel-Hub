import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { uploadResume, getResumeSignedUrl, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { FileValidationError } from "@/lib/file-signature";

const MAX_SIZE = 5 * 1024 * 1024; // 5MB
const ALLOWED_TYPES = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];

// POST /api/profile/resume — multipart/form-data with a "file" field
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "File uploads aren't configured yet — add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env." },
      { status: 503 }
    );
  }

  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: "Only PDF or Word documents are accepted." }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "File is too large — 5MB max." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  try {
    const storagePath = await uploadResume(userId, file);
    await prisma.profile.upsert({
      where: { userId },
      update: { resumeUrl: storagePath },
      create: { userId, resumeUrl: storagePath },
    });
    const signedUrl = await getResumeSignedUrl(storagePath);
    return NextResponse.json({ storagePath, signedUrl });
  } catch (err) {
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("Resume upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}

// GET /api/profile/resume — a fresh signed URL for the current stored resume
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const profile = await prisma.profile.findUnique({ where: { userId } });
  if (!profile?.resumeUrl) return NextResponse.json({ signedUrl: null });

  const signedUrl = await getResumeSignedUrl(profile.resumeUrl);
  return NextResponse.json({ signedUrl });
}
