import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { matchesDeclaredType, FileValidationError } from "@/lib/file-signature";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Re-encodes image bytes through sharp — same "decode and redraw" treatment
 * already applied to opportunity images below, which strips any polyglot
 * payload hiding past the real pixel data and guarantees the bytes are
 * genuinely decodable image data, not just something that starts with the
 * right magic bytes. Always outputs PNG regardless of the source format. */
async function reencodeImage(buffer: Buffer, maxDimension: number): Promise<Buffer> {
  // Lazy-imported rather than a top-level `import sharp from "sharp"` — sharp
  // ships platform-native binaries that need next.config.js's
  // outputFileTracingIncludes to actually be present in a route's deployed
  // bundle (see that file's comment). A top-level import used to drag sharp
  // into every file that imported ANYTHING from this module — including
  // page routes (contact-messages, company-verifications, app/settings) that
  // only wanted an unrelated storage helper and never called an image
  // function at all — and those routes aren't (and shouldn't need to be) in
  // the includes list, so they crashed with ERR_DLOPEN_FAILED on load in
  // production. A dynamic import only pulls sharp in for the actual request
  // that calls one of the three functions below, which are the only ones
  // that need it and are the only ones the includes list has to cover.
  const { default: sharp } = await import("sharp");
  return sharp(buffer)
    .resize(maxDimension, maxDimension, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
}

// The client-supplied filename's extension used to be interpolated directly
// into the storage path (`${userId}/${Date.now()}.${ext}`) — a name like
// "x.png/../../other-user/avatar" would inject "../" into the path of a
// service-role-key client that bypasses RLS. Strips everything but a short
// alphanumeric extension.
function safeExtension(filename: string, fallback: string): string {
  const raw = filename.split(".").pop() || "";
  const cleaned = raw.replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase();
  return cleaned || fallback;
}

const RESUME_BUCKET = "resumes";

export function isStorageConfigured() {
  return !!(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

// Server-only client using the service role key — bypasses row-level security,
// so this file must never be imported from client components. Used to upload
// on the user's behalf into a private bucket (resumes contain PII: name,
// phone, address — a public bucket would make every resume URL-guessable).
function getAdminClient() {
  if (!isStorageConfigured()) {
    throw new Error(
      "Supabase storage is not configured (missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)."
    );
  }
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function uploadResume(
  userId: string,
  file: File
): Promise<string> {
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!matchesDeclaredType(buffer, file.type)) {
    throw new FileValidationError("That file's contents don't match its declared type.");
  }

  const supabase = getAdminClient();
  const ext = safeExtension(file.name, "pdf");
  const path = `${userId}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(RESUME_BUCKET)
    .upload(path, buffer, { contentType: file.type, upsert: false });

  if (error) throw new Error(`Resume upload failed: ${error.message}`);
  return path; // stored on Profile.resumeUrl — a storage path, not a public URL
}

// Signed URLs expire (1 hour here) — generate a fresh one each time the resume
// needs to be displayed/downloaded rather than storing a permanent link.
export async function getResumeSignedUrl(
  storagePath: string
): Promise<string | null> {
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
export async function uploadAvatar(
  userId: string,
  file: File
): Promise<string> {
  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let pngBuffer: Buffer;
  try {
    pngBuffer = await reencodeImage(rawBuffer, 512);
  } catch {
    throw new FileValidationError("That file isn't a valid image.");
  }

  const supabase = getAdminClient();
  const path = `${userId}/${Date.now()}.png`;

  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, pngBuffer, { contentType: "image/png", upsert: true });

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
  const allowedTypes = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "application/pdf",
  ];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Attachment must be an image (PNG, JPG, WEBP) or PDF.");
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let uploadBuffer: Buffer;
  let contentType: string;
  let ext: string;
  if (IMAGE_TYPES.has(file.type)) {
    try {
      uploadBuffer = await reencodeImage(rawBuffer, 2000);
    } catch {
      throw new FileValidationError("That file isn't a valid image.");
    }
    contentType = "image/png";
    ext = "png";
  } else {
    if (!matchesDeclaredType(rawBuffer, file.type)) {
      throw new FileValidationError("That file's contents don't match its declared type.");
    }
    uploadBuffer = rawBuffer;
    contentType = file.type;
    ext = safeExtension(file.name, "pdf");
  }

  const supabase = getAdminClient();
  // Not user-scoped like resumes/avatars (contact form is usable while
  // logged out) — a random prefix instead, still unguessable.
  const path = `${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(CONTACT_ATTACHMENT_BUCKET)
    .upload(path, uploadBuffer, { contentType, upsert: false });

  if (error) throw new Error(`Attachment upload failed: ${error.message}`);
  return path;
}

const APPLICATION_DOCUMENT_BUCKET = "application-documents";
const MAX_APPLICATION_DOCUMENT_SIZE = 10 * 1024 * 1024; // 10MB — a scanned transcript/ID can be larger than a screenshot

// A candidate's response to a recruiter's document request (transcript, ID,
// portfolio, etc.) — private like resumes, scoped by applicationId rather
// than userId since it's meaningful in the context of one specific
// application, not the candidate's account generally.
export async function uploadApplicationDocument(applicationId: string, file: File): Promise<string> {
  if (file.size > MAX_APPLICATION_DOCUMENT_SIZE) {
    throw new Error("File must be under 10MB.");
  }
  const allowedTypes = ["image/png", "image/jpeg", "image/webp", "application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("File must be an image (PNG, JPG, WEBP), PDF, or Word document.");
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let uploadBuffer: Buffer;
  let contentType: string;
  let ext: string;
  if (IMAGE_TYPES.has(file.type)) {
    try {
      uploadBuffer = await reencodeImage(rawBuffer, 2000);
    } catch {
      throw new FileValidationError("That file isn't a valid image.");
    }
    contentType = "image/png";
    ext = "png";
  } else {
    if (!matchesDeclaredType(rawBuffer, file.type)) {
      throw new FileValidationError("That file's contents don't match its declared type.");
    }
    uploadBuffer = rawBuffer;
    contentType = file.type;
    ext = safeExtension(file.name, "pdf");
  }

  const supabase = getAdminClient();
  const path = `${applicationId}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(APPLICATION_DOCUMENT_BUCKET)
    .upload(path, uploadBuffer, { contentType, upsert: false });

  if (error) throw new Error(`Document upload failed: ${error.message}`);
  return path;
}

export async function getApplicationDocumentSignedUrl(storagePath: string): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(APPLICATION_DOCUMENT_BUCKET)
    .createSignedUrl(storagePath, 60 * 60);

  if (error) return null;
  return data.signedUrl;
}

export async function getContactAttachmentSignedUrl(
  storagePath: string
): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(CONTACT_ATTACHMENT_BUCKET)
    .createSignedUrl(storagePath, 60 * 60); // 1 hour — same reasoning as resumes, fresh link generated each time an admin views it rather than a permanent one

  if (error) return null;
  return data.signedUrl;
}

const TEAM_CHAT_FILE_BUCKET = "team-chat-files";
const MAX_TEAM_CHAT_FILE_SIZE = 25 * 1024 * 1024; // 25MB — comfortably covers images/PDFs/docs; anything bigger (long screen recordings etc.) should be linked externally instead of uploaded
const TEAM_CHAT_ALLOWED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

// Shared file storage for the internal Team Chat platform (channel messages
// and task attachments both funnel through this one bucket — see
// ChannelAttachment.channelId/messageId/taskId). Private like resumes/
// application-documents, scoped by channelId rather than userId (an
// attachment belongs to a channel's history, not any one admin's account),
// signed URL generated fresh on read rather than stored permanently.
// Images get the same re-encode treatment as everywhere else in this file;
// videos/PDFs/docs are stored as-is behind matchesDeclaredType +
// checkFileReputation (called by the route, not here, since virus-scan.ts
// is a separate concern this module doesn't otherwise depend on).
export async function uploadTeamChatFile(
  channelId: string,
  file: File
): Promise<{ path: string; contentType: string }> {
  if (file.size > MAX_TEAM_CHAT_FILE_SIZE) {
    throw new Error("File must be under 25MB.");
  }
  if (!TEAM_CHAT_ALLOWED_TYPES.includes(file.type)) {
    throw new Error("That file type isn't supported. Try an image, video, PDF, Word, or Excel file.");
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let uploadBuffer: Buffer;
  let contentType: string;
  let ext: string;
  if (IMAGE_TYPES.has(file.type)) {
    try {
      uploadBuffer = await reencodeImage(rawBuffer, 2000);
    } catch {
      throw new FileValidationError("That file isn't a valid image.");
    }
    contentType = "image/png";
    ext = "png";
  } else {
    // GIFs and videos aren't re-encoded (sharp doesn't preserve GIF
    // animation, and video re-encoding is out of scope for this feature) —
    // matchesDeclaredType still checks magic bytes where it recognizes the
    // format, and passes unknown-but-allowlisted formats through.
    if (!matchesDeclaredType(rawBuffer, file.type)) {
      throw new FileValidationError("That file's contents don't match its declared type.");
    }
    uploadBuffer = rawBuffer;
    contentType = file.type;
    ext = safeExtension(file.name, "bin");
  }

  const supabase = getAdminClient();
  const path = `${channelId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(TEAM_CHAT_FILE_BUCKET)
    .upload(path, uploadBuffer, { contentType, upsert: false });

  if (error) throw new Error(`File upload failed: ${error.message}`);
  return { path, contentType };
}

export async function getTeamChatFileSignedUrl(storagePath: string): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(TEAM_CHAT_FILE_BUCKET)
    .createSignedUrl(storagePath, 60 * 60);

  if (error) return null;
  return data.signedUrl;
}

export async function deleteTeamChatFile(storagePath: string): Promise<void> {
  if (!isStorageConfigured()) return;
  const supabase = getAdminClient();
  await supabase.storage.from(TEAM_CHAT_FILE_BUCKET).remove([storagePath]);
}

const INTERVIEW_VIDEO_BUCKET = "interview-videos";
// 40MB per answer. An answer is capped at 3 minutes client-side
// (MAX_RECORDING_MS in VoiceInterviewPanel) and recorded at a deliberately
// low bitrate, which lands well under this — the ceiling exists to reject
// a tampered client, not to constrain a normal answer. Comfortably inside
// the 100MB Vercel request-body limit, with headroom for the multipart
// envelope.
const MAX_INTERVIEW_VIDEO_SIZE = 40 * 1024 * 1024;
// MediaRecorder output varies by browser: Chrome/Firefox produce webm,
// Safari/iOS produce mp4. Compared against the base type only (everything
// before ";"), because browsers append a codecs parameter inconsistently —
// the same bug already fixed once in the transcribe route's audio
// allowlist, where an exact-string match rejected every iPhone recording.
const INTERVIEW_VIDEO_BASE_TYPES = ["video/webm", "video/mp4"];

/**
 * One recorded answer from a company-referred interview (see
 * InterviewTurn.videoPath). Private bucket, read back only through a
 * freshly-generated signed URL — this is video of someone's face answering
 * questions about their career, so a guessable public URL is out of the
 * question, and a permanently-signed one that outlives the hiring process
 * nearly as bad.
 *
 * Pathed by sessionId so one interview's clips live together and a whole
 * session can be swept in one prefix delete when retention lands.
 * Deliberately NOT re-encoded: sharp doesn't do video, and shelling out to
 * ffmpeg inside a serverless function to transcode a 3-minute clip is both
 * slow and far outside what this feature needs — the clip is played back
 * by a browser <video> element in the same formats a browser recorded.
 */
export async function uploadInterviewAnswerVideo(
  sessionId: string,
  turnIndex: number,
  file: File
): Promise<{ path: string; contentType: string }> {
  if (file.size > MAX_INTERVIEW_VIDEO_SIZE) {
    throw new FileValidationError("That recording is too large — 40MB max per answer.");
  }

  const baseType = file.type.split(";")[0].trim().toLowerCase();
  if (!INTERVIEW_VIDEO_BASE_TYPES.includes(baseType)) {
    throw new FileValidationError("Unsupported video format.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  // Magic-byte check, same chain the team-chat and application-document
  // uploads use — a declared video/webm that's actually something else
  // shouldn't reach storage just because the Content-Type said so.
  if (!matchesDeclaredType(buffer, baseType)) {
    throw new FileValidationError("That recording's contents don't match its declared type.");
  }

  const supabase = getAdminClient();
  const ext = baseType === "video/mp4" ? "mp4" : "webm";
  const path = `${sessionId}/turn-${turnIndex}-${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(INTERVIEW_VIDEO_BUCKET)
    .upload(path, buffer, { contentType: baseType, upsert: false });

  if (error) throw new Error(`Interview video upload failed: ${error.message}`);
  return { path, contentType: baseType };
}

export async function getInterviewAnswerVideoSignedUrl(storagePath: string): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(INTERVIEW_VIDEO_BUCKET)
    .createSignedUrl(storagePath, 60 * 60);

  if (error) return null;
  return data.signedUrl;
}

/**
 * Removes every clip for one interview session. Takes the paths rather than
 * listing the prefix itself, so the caller (which already has the turn rows)
 * doesn't need a second round-trip to Storage.
 */
export async function deleteInterviewAnswerVideos(storagePaths: string[]): Promise<void> {
  if (!isStorageConfigured() || storagePaths.length === 0) return;
  const supabase = getAdminClient();
  await supabase.storage.from(INTERVIEW_VIDEO_BUCKET).remove(storagePaths);
}

/**
 * Removes a candidate's uploaded documents for one application.
 *
 * Takes paths rather than listing the prefix, same shape as
 * deleteInterviewAnswerVideos — the caller already holds the rows. Used by
 * the complete-deletion path: the DocumentRequest rows cascade away with the
 * Application, which would otherwise leave the files themselves in the
 * bucket with nothing pointing at them.
 */
export async function deleteApplicationDocuments(storagePaths: string[]): Promise<void> {
  if (!isStorageConfigured() || storagePaths.length === 0) return;
  const supabase = getAdminClient();
  await supabase.storage.from(APPLICATION_DOCUMENT_BUCKET).remove(storagePaths);
}

const SESSION_REPLAY_BUCKET = "session-replays";

// The rrweb event-stream JSON for one captured session (see
// SessionReplayRecorder + /api/session-replay) — private like resumes: a
// replay can contain page content an admin shouldn't be able to guess a URL
// to. Recorded with maskAllInputs, so typed field VALUES are never in this
// blob at all, but page content (opportunity details, admin-visible data
// rendered on screen) still is, so it stays private regardless.
export async function uploadSessionReplay(
  sessionLabel: string,
  eventsJson: string
): Promise<string> {
  const supabase = getAdminClient();
  const path = `${sessionLabel}/${crypto.randomUUID()}.json`;
  const blob = new Blob([eventsJson], { type: "application/json" });

  const { error } = await supabase.storage
    .from(SESSION_REPLAY_BUCKET)
    .upload(path, blob, { contentType: "application/json", upsert: false });

  if (error) throw new Error(`Session replay upload failed: ${error.message}`);
  return path;
}

export async function getSessionReplaySignedUrl(
  storagePath: string
): Promise<string | null> {
  if (!isStorageConfigured()) return null;
  const supabase = getAdminClient();
  const { data, error } = await supabase.storage
    .from(SESSION_REPLAY_BUCKET)
    .createSignedUrl(storagePath, 60 * 60);

  if (error) return null;
  return data.signedUrl;
}

// Called by the daily cleanup sweep (piggybacked on synthetic-checks) once a
// SessionReplay row passes its 30-day expiresAt — removes the Storage blob
// itself, not just the Postgres row, so storage actually stays bounded.
export async function deleteSessionReplay(storagePath: string): Promise<void> {
  if (!isStorageConfigured()) return;
  const supabase = getAdminClient();
  await supabase.storage.from(SESSION_REPLAY_BUCKET).remove([storagePath]);
}

const OPPORTUNITY_IMAGE_BUCKET = "opportunity-images";

const CATEGORY_VISUAL_HINTS: Record<string, string> = {
  SCHOLARSHIP:
    "a graduation cap, open books, and a diploma, academic and aspirational mood",
  FREE_TRAINING:
    "a person learning at a laptop with course materials, growth-oriented mood",
  PAID_TRAINING:
    "a person learning at a laptop with course materials, growth-oriented mood",
  JOB: "a modern professional office setting, people collaborating, confident and driven mood",
  INTERNSHIP:
    "a young professional at their first desk job, mentorship and opportunity mood",
  GRANT:
    "hands exchanging support, growth and funding mood, plants or seedlings as a growth metaphor",
  FELLOWSHIP:
    "a small group of professionals in discussion, prestige and collaboration mood",
  COMPETITION: "a trophy or medal, achievement and celebration mood",
};

/**
 * Generates an image via Cloudflare Workers AI (FLUX Schnell — fast,
 * genuinely free-tier) and hosts it in our own Supabase Storage rather
 * than relying on Cloudflare's inference endpoint being fast on every
 * single page load — generate once here, serve our own copy afterward.
 *
 * Cloudflare's hosted flux-1-schnell has NO width/height parameter — its
 * output size is fixed and can't be requested at generation time
 * (confirmed against their own documented schema: only `prompt` and
 * `steps` are accepted). So instead of hoping the frontend's object-cover
 * handles a mismatched aspect ratio well, we crop server-side to a real
 * 16:9-ish card shape before ever uploading it.
 */
export async function generateOpportunityImage(
  title: string,
  organization: string,
  category?: string
): Promise<string> {
  const visualHint =
    (category && CATEGORY_VISUAL_HINTS[category]) ||
    "an opportunity and growth theme, optimistic mood";
  const prompt = `Professional, editorial flat-design illustration for "${title}" at ${organization}. Depicts ${visualHint}. No text, no logos, no watermarks, high quality, clean composition with breathing room at the edges for cropping.`;
  const requestBody = { prompt }; // only the officially documented parameter — seed isn't in Cloudflare's own formal schema for this model, and was the actual cause of an earlier "Invalid input" error

  console.log(
    "Cloudflare image generation — request body:",
    JSON.stringify(requestBody)
  );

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
  console.log("Cloudflare image generation — response status:", res.status);

  if (!res.ok)
    throw new Error(
      `Image generation failed: ${res.status} ${rawResponseText}`
    );

  const aiResponse = JSON.parse(rawResponseText);
  const rawImageBuffer = Buffer.from(aiResponse.result.image, "base64");

  // "attention" crops toward the most visually interesting region instead
  // of a blind center-crop — matters a lot here since Cloudflare's fixed
  // output shape rarely matches our card's actual aspect ratio. Lazy
  // import — see reencodeImage's comment above for why.
  const { default: sharp } = await import("sharp");
  const croppedBuffer = await sharp(rawImageBuffer)
    .resize(1200, 675, { fit: "cover", position: "attention" })
    .png()
    .toBuffer();

  const blob = new Blob([croppedBuffer], { type: "image/png" });

  const supabase = getAdminClient();
  const path = `${crypto.randomUUID()}.png`;
  const { error } = await supabase.storage
    .from(OPPORTUNITY_IMAGE_BUCKET)
    .upload(path, blob, { contentType: "image/png", upsert: false });

  if (error)
    throw new Error(`Opportunity image upload failed: ${error.message}`);

  const { data } = supabase.storage
    .from(OPPORTUNITY_IMAGE_BUCKET)
    .getPublicUrl(path);
  return data.publicUrl;
}

const MAX_REHOST_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    // 10/8, 127/8 (loopback), 0/8, 169.254/16 (link-local — covers the AWS/GCP/Azure
    // 169.254.169.254 metadata endpoint), 172.16/12, 192.168/16, 100.64/10 (CGNAT).
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fe80:")) return true; // link-local
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique local, fc00::/7
    if (lower.startsWith("::ffff:")) {
      const v4 = lower.split(":").pop();
      if (v4 && net.isIPv4(v4)) return isPrivateOrReservedIp(v4);
    }
    return false;
  }
  return true; // couldn't classify it — reject rather than guess
}

/**
 * Downloads an admin/recruiter-pasted opportunity image URL server-side,
 * re-encodes it, and stores our own copy — closing the "open image proxy"
 * next.config.js's remotePatterns previously left open (any https:// host
 * was allowed through next/image's /_next/image endpoint indefinitely,
 * which is an SSRF/DoS surface: the server fetches whatever URL an
 * admin/recruiter pastes). After this, imageUrl always points at our own
 * Supabase bucket, so remotePatterns can be scoped back down to just
 * *.supabase.co.
 *
 * DNS is resolved and checked against private/reserved ranges before
 * fetching, blocking the common cases (localhost, 169.254.169.254 cloud
 * metadata, internal 10.x/172.16.x/192.168.x hosts). This doesn't close a
 * DNS-rebinding race (the IP could theoretically change between our lookup
 * and fetch()'s own connection) — a fully airtight fix needs a pinned-IP
 * HTTP agent, which is a larger change; documented here as a known,
 * narrow residual rather than silently unaddressed. Redirects are refused
 * outright rather than followed, since a redirect target wasn't covered by
 * the DNS check above.
 */
export async function rehostExternalOpportunityImage(sourceUrl: string): Promise<string> {
  const parsed = new URL(sourceUrl);

  // Already our own bucket (re-saving an opportunity that was rehosted
  // before, or the AI-generated-image path) — nothing to do.
  const ownHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null;
  if (ownHost && parsed.hostname === ownHost) return sourceUrl;

  if (parsed.protocol !== "https:") throw new Error("Only https:// image URLs are supported.");
  if (parsed.username || parsed.password) throw new Error("Image URL must not contain credentials.");

  const resolved = await dns.lookup(parsed.hostname, { all: true }).catch(() => []);
  if (resolved.length === 0) throw new Error("Could not resolve that image URL's host.");
  if (resolved.some(({ address }) => isPrivateOrReservedIp(address))) {
    throw new Error("That image host resolves to a non-public address and can't be used.");
  }

  const res = await fetch(parsed.toString(), {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": "NextLevelHub-ImageFetcher/1.0" },
  });
  if (res.status >= 300 && res.status < 400) {
    throw new Error("That image URL redirects elsewhere — please paste the final direct image link instead.");
  }
  if (!res.ok) throw new Error(`Could not fetch that image (HTTP ${res.status}).`);

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.startsWith("image/")) throw new Error("That URL didn't return an image.");

  const contentLength = Number(res.headers.get("content-length") || "0");
  if (contentLength > MAX_REHOST_IMAGE_BYTES) throw new Error("That image is too large (max 8MB).");

  const rawBuffer = Buffer.from(await res.arrayBuffer());
  if (rawBuffer.byteLength > MAX_REHOST_IMAGE_BYTES) throw new Error("That image is too large (max 8MB).");

  // Re-encoding (not just copying the bytes) both normalizes the crop, same
  // as the AI-generated path above, and strips anything beyond raw pixel
  // data — a polyglot payload or malformed-metadata exploit hiding in the
  // original file doesn't survive being decoded and redrawn. Lazy import —
  // see reencodeImage's comment near the top of this file for why.
  const { default: sharp } = await import("sharp");
  const croppedBuffer = await sharp(rawBuffer)
    .resize(1200, 675, { fit: "cover", position: "attention" })
    .png()
    .toBuffer();

  const blob = new Blob([croppedBuffer], { type: "image/png" });
  const supabase = getAdminClient();
  const path = `${crypto.randomUUID()}.png`;
  const { error } = await supabase.storage
    .from(OPPORTUNITY_IMAGE_BUCKET)
    .upload(path, blob, { contentType: "image/png", upsert: false });
  if (error) throw new Error(`Opportunity image upload failed: ${error.message}`);

  const { data } = supabase.storage.from(OPPORTUNITY_IMAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

const TTS_CACHE_BUCKET = "tts-cache";

// Content-addressed cache of synthesized interview questions.
//
// Both TTS providers are on free tiers with hard daily ceilings (Orpheus caps
// at 3600 tokens/day), and the usage pattern wastes almost all of it: HR
// interview questions repeat heavily across candidates — "Tell me about
// yourself" was being synthesized from scratch for every single person. With
// 15 candidates a day that's 15 identical API calls for one clip.
//
// Keyed by sha256(questionText + voice), so the cache hits whenever the same
// question is asked in the same voice, regardless of candidate or session.
// Private bucket: a cached clip is read back by the server and streamed to
// the candidate, never linked directly, so there's no reason to make these
// publicly addressable.
//
// Cache misses and storage failures are non-fatal everywhere below — this is
// a quota optimization, and TTS already degrades to the browser voice. A
// broken cache must never be the reason an interview loses its voice.
export async function getCachedTtsAudio(cacheKey: string): Promise<Buffer | null> {
  if (!isStorageConfigured()) return null;
  try {
    const supabase = getAdminClient();
    const { data, error } = await supabase.storage.from(TTS_CACHE_BUCKET).download(`${cacheKey}.wav`);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  } catch {
    return null;
  }
}

export async function putCachedTtsAudio(cacheKey: string, audio: Buffer): Promise<void> {
  if (!isStorageConfigured()) return;
  try {
    const supabase = getAdminClient();
    // upsert so a concurrent write for the same question is harmless rather
    // than an error — two candidates hitting the same new question at once is
    // the normal case, not an edge one.
    const { error } = await supabase.storage
      .from(TTS_CACHE_BUCKET)
      .upload(`${cacheKey}.wav`, audio, { contentType: "audio/wav", upsert: true });

    // Self-provisioning, unlike every other bucket here. The others hold user
    // data and were created deliberately in the Supabase dashboard; this one
    // holds regenerable audio, and a cache that silently does nothing until
    // someone remembers to click "New bucket" is a cache that never saves the
    // quota it exists to save — which is exactly what happened: the breakers
    // and the cache shipped, the bucket didn't, and the 429s continued.
    //
    // Runs only on the "bucket not found" path, so it's one wasted round-trip
    // once rather than a check on every synthesis. Still non-fatal: if the
    // service-role key can't create buckets, TTS carries on uncached.
    if (error && /not found/i.test(error.message)) {
      await supabase.storage.createBucket(TTS_CACHE_BUCKET, { public: false });
      await supabase.storage
        .from(TTS_CACHE_BUCKET)
        .upload(`${cacheKey}.wav`, audio, { contentType: "audio/wav", upsert: true });
    }
  } catch {
    // Deliberately silent: see the note above.
  }
}
