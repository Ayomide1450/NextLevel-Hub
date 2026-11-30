import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { uploadAvatar, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { FileValidationError } from "@/lib/file-signature";

const MAX_SIZE = 3 * 1024 * 1024; // 3MB — a letterhead logo renders at 34px
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

// POST /api/recruiter/company-logo — multipart/form-data with a "file" field.
//
// Profile.companyLogoUrl was a paste-a-URL field, which assumed the company
// already hosts its logo somewhere public and can find that URL. Most can't,
// and the one place this logo actually matters is the letterhead on mail sent
// to candidates — so a company with no hosted image silently got the monogram
// fallback forever.
//
// Reuses uploadAvatar() rather than adding a bucket: it's keyed by an opaque
// id and re-encodes whatever it's given to a square PNG, which is exactly the
// shape a letterhead wants. The avatars bucket is public, which is required
// here — an email client fetches this image with no cookies and no signed
// URL, so a private bucket would render as a broken image in every inbox.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "File uploads aren't configured yet." },
      { status: 503 }
    );
  }

  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: "Only JPG, PNG, or WEBP images are accepted." }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "Image is too large — 3MB max." }, { status: 400 });
  }

  // Same validation chain as every other upload in the app — the declared
  // content type is attacker-controlled, so the bytes get checked too.
  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  try {
    const url = await uploadAvatar(`company-logos/${userId}`, file);
    await prisma.profile.upsert({
      where: { userId },
      update: { companyLogoUrl: url },
      create: { userId, companyLogoUrl: url },
    });
    return NextResponse.json({ companyLogoUrl: url });
  } catch (err) {
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("Company logo upload failed:", err);
    return NextResponse.json({ error: "Couldn't upload that image. Please try again." }, { status: 502 });
  }
}
