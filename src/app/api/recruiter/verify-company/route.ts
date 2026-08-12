import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { uploadResume, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { FileValidationError } from "@/lib/file-signature";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { isSafeHttpUrl } from "@/lib/validate-url";
import { escapeHtml } from "@/lib/html-escape";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"];

// POST /api/recruiter/verify-company — multipart/form-data with a "file"
// field (the CAC registration document). Reuses the same storage upload
// path used for resumes — same bucket, same per-user isolation, just a
// different document type going through it. Not gated behind
// verificationStatus === "APPROVED" — this route IS how a recruiter becomes
// APPROVED, so that would be circular. Rate-limited instead (file upload +
// admin-notify email per call, cheap to spam otherwise).
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, name: true, email: true } });
  if (!user || user.role !== "RECRUITER") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { allowed, retryAfterMs } = await checkRateLimit(`verify-company:${userId}`, 5, 60 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many submissions — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  if (!isStorageConfigured()) {
    return NextResponse.json({ error: "File uploads aren't configured yet." }, { status: 503 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file provided." }, { status: 400 });
  if (!ALLOWED_TYPES.includes(file.type)) return NextResponse.json({ error: "Only PDF, JPG, or PNG are accepted." }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "File is too large — 5MB max." }, { status: 400 });

  const natureOfBusiness = formData.get("natureOfBusiness") as string | null;
  const businessAddress = formData.get("businessAddress") as string | null;
  const cacNumber = formData.get("cacNumber") as string | null;
  const tin = formData.get("tin") as string | null;
  const companyWebsite = formData.get("companyWebsite") as string | null;
  const companySocialUrl = formData.get("companySocialUrl") as string | null;
  const submitterRole = formData.get("submitterRole") as string | null;

  if (!natureOfBusiness || !businessAddress || !cacNumber || !submitterRole) {
    return NextResponse.json({ error: "Nature of business, business address, CAC number, and your role at the company are all required." }, { status: 400 });
  }
  // These are rendered as raw <a href> on the admin review page — a
  // javascript: value would run in the reviewing admin's browser on click.
  if (companyWebsite && !isSafeHttpUrl(companyWebsite)) {
    return NextResponse.json({ error: "Company website must be a valid http(s) URL." }, { status: 400 });
  }
  if (companySocialUrl && !isSafeHttpUrl(companySocialUrl)) {
    return NextResponse.json({ error: "Company social URL must be a valid http(s) URL." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const reputation = await checkFileReputation(buffer, file.name);
  if (!reputation.safe) {
    return NextResponse.json({ error: `This file couldn't be accepted: ${reputation.reason}` }, { status: 400 });
  }

  try {
    const storagePath = await uploadResume(userId, file);
    await prisma.profile.update({
      where: { userId },
      data: {
        companyRegDocUrl: storagePath,
        verificationStatus: "PENDING",
        natureOfBusiness,
        businessAddress,
        cacNumber,
        tin: tin || null,
        companyWebsite: companyWebsite || null,
        companySocialUrl: companySocialUrl || null,
        submitterRole,
      },
    });

    notifyAllAdmins(
      "New company verification submitted",
      `<p><strong>${escapeHtml(user.name || "A recruiter")}</strong> (${escapeHtml(user.email)}) submitted a CAC document for company verification.</p>
       <p>Review it at /admin/company-verifications.</p>`
    ).catch(() => {});

    return NextResponse.json({ submitted: true });
  } catch (err) {
    if (err instanceof FileValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("CAC upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}
