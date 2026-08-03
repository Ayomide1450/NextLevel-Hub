import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { uploadAvatar, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { FileValidationError } from "@/lib/file-signature";

const MAX_SIZE = 3 * 1024 * 1024; // 3MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

// POST /api/admin/profile/avatar — multipart/form-data with a "file" field.
// Admin-account equivalent of /api/profile/avatar; shares the same
// uploadAvatar() storage helper (it's keyed by an opaque id, so it works
// for either AdminUser or User rows).
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
    return NextResponse.json({ error: "Only JPG, PNG, or WEBP images are accepted." }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "Image is too large — 3MB max." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  try {
    const publicUrl = await uploadAvatar(admin.id, file);
    await prisma.adminUser.update({ where: { id: admin.id }, data: { image: publicUrl } });
    return NextResponse.json({ url: publicUrl });
  } catch (err) {
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("Admin avatar upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}
