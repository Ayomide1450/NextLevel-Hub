import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";

const MAX_SIZE = 5 * 1024 * 1024; // 5MB

// POST /api/ai/resume/extract — multipart "file" (.pdf, .docx, or .txt)
// Pulls plain text out of the upload so it can go straight into the same
// textarea/flow the paste-based analyzer already uses — one analysis path,
// two ways to get text into it.
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`resume-extract:${userId}`, 15, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many uploads too quickly — please slow down." }, { status: 429 });

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "File is too large — 5MB max." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const name = file.name.toLowerCase();

  try {
    let text = "";

    if (name.endsWith(".pdf") || file.type === "application/pdf") {
      const pdfParse = (await import("pdf-parse")).default;
      const result = await pdfParse(buffer);
      text = result.text;
    } else if (name.endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
    } else if (name.endsWith(".txt") || file.type === "text/plain") {
      text = buffer.toString("utf-8");
    } else {
      return NextResponse.json(
        { error: "Unsupported file type. Please upload a PDF, DOCX, or TXT file." },
        { status: 400 }
      );
    }

    text = text.trim();
    if (text.length < 20) {
      return NextResponse.json(
        { error: "Couldn't find readable text in that file — it may be a scanned image. Try pasting the text instead." },
        { status: 422 }
      );
    }

    return NextResponse.json({ text });
  } catch (err) {
    console.error("Resume text extraction error:", err);
    return NextResponse.json({ error: "Couldn't read that file. Try a different format or paste the text instead." }, { status: 500 });
  }
}
