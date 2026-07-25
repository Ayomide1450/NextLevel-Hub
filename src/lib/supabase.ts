import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";

const RESUME_BUCKET = "resumes";

export function isStorageConfigured() {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

// Server-only client using the service role key — bypasses row-level security,
// so this file must never be imported from client components. Used to upload
// on the user's behalf into a private bucket (resumes contain PII: name,
// phone, address — a public bucket would make every resume URL-guessable).
function getAdminClient() {
  if (!isStorageConfigured()) {
    throw new Error("Supabase storage is not configured (missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  }
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function uploadResume(userId: string, file: File): Promise<string> {
  const supabase = getAdminClient();
  const ext = file.name.split(".").pop() || "pdf";
  const path = `${userId}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(RESUME_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) throw new Error(`Resume upload failed: ${error.message}`);
  return path; // stored on Profile.resumeUrl — a storage path, not a public URL
}

// Signed URLs expire (1 hour here) — generate a fresh one each time the resume
// needs to be displayed/downloaded rather than storing a permanent link.
export async function getResumeSignedUrl(storagePath: string): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(RESUME_BUCKET)
    .createSignedUrl(storagePath, 60 * 60);

  if (error) return null;
  return data.signedUrl;
}

const AVATAR_BUCKET = "avatars";

// Avatars are low-sensitivity and meant to be displayed everywhere in the UI
// (topbar, sidebar), so — unlike resumes — this bucket should be created as
// PUBLIC in the Supabase dashboard, and we return a permanent public URL
// instead of a short-lived signed one.
export async function uploadAvatar(userId: string, file: File): Promise<string> {
  const supabase = getAdminClient();
  const ext = file.name.split(".").pop() || "jpg";
  const path = `${userId}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: true });

  if (error) throw new Error(`Avatar upload failed: ${error.message}`);

  const { data } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

const CONTACT_ATTACHMENT_BUCKET = "contact-attachments";
const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024; // 5MB — a screenshot doesn't need to be bigger than this

// Contact form attachments (a screenshot/proof of an error) — private like
// resumes, not public like avatars: a screenshot could show account details,
// error messages with real data, or other things that shouldn't be
// guessable via a public URL.
export async function uploadContactAttachment(file: File): Promise<string> {
  if (file.size > MAX_ATTACHMENT_SIZE) {
    throw new Error("Attachment must be under 5MB.");
  }
  const allowedTypes = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Attachment must be an image (PNG, JPG, WEBP) or PDF.");
  }

  const supabase = getAdminClient();
  const ext = file.name.split(".").pop() || "png";
  // Not user-scoped like resumes/avatars (contact form is usable while
  // logged out) — a random prefix instead, still unguessable.
  const path = `${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(CONTACT_ATTACHMENT_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) throw new Error(`Attachment upload failed: ${error.message}`);
  return path;
}

export async function getContactAttachmentSignedUrl(storagePath: string): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(CONTACT_ATTACHMENT_BUCKET)
    .createSignedUrl(storagePath, 60 * 60); // 1 hour — same reasoning as resumes, fresh link generated each time an admin views it rather than a permanent one

  if (error) return null;
  return data.signedUrl;
}

const OPPORTUNITY_IMAGE_BUCKET = "opportunity-images";

/**
 * Generates an image via Cloudflare Workers AI (FLUX Schnell — fast,
 * genuinely free-tier) and hosts it in our own Supabase Storage rather
 * than relying on Cloudflare's inference endpoint being fast on every
 * single page load — generate once here, serve our own copy afterward.
 */
export async function generateOpportunityImage(title: string, organization: string): Promise<string> {
  const prompt = `Professional, editorial illustration representing "${title}" at ${organization}, flat design, bright optimistic mood, no text or logos, high quality`;
  const requestBody = { prompt }; // only the officially documented parameter — Cloudflare's formal schema for this model lists just prompt and steps, not seed (which appears in their example code but not their own parameters table)

  console.log("Cloudflare image generation — request body:", JSON.stringify(requestBody));

  // Cloudflare Workers AI's FLUX Schnell — "schnell" (German for "fast")
  // is purpose-built for a handful of generation steps and typically
  // finishes in a few seconds, unlike Pollinations which was routinely
  // taking long enough to hit even a 60-second Vercel function timeout.
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(25000),
    }
  );

  const rawResponseText = await res.text();
  console.log("Cloudflare image generation — response:", res.status, rawResponseText);

  if (!res.ok) throw new Error(`Image generation failed: ${res.status} ${rawResponseText}`);

  const aiResponse = JSON.parse(rawResponseText);
  // Workers AI returns base64-encoded image data, not a direct file — needs decoding before it's a real uploadable blob.
  const blob = new Blob([Buffer.from(aiResponse.result.image, "base64")], { type: "image/png" });

  const supabase = getAdminClient();
  const path = `${crypto.randomUUID()}.png`;
  const { error } = await supabase.storage
    .from(OPPORTUNITY_IMAGE_BUCKET)
    .upload(path, blob, { contentType: "image/png", upsert: false });

  if (error) throw new Error(`Opportunity image upload failed: ${error.message}`);

  const { data } = supabase.storage.from(OPPORTUNITY_IMAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}
