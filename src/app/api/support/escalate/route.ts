import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { escapeHtml } from "@/lib/html-escape";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// POST /api/support/escalate — { transcript: {role, content}[] }
// The AI Help widget's "hand off to a human" action. This is intentionally
// NOT live chat — no real-time connection, no online-presence tracking for
// admins. It's an async handoff: the conversation so far is saved as a
// ContactMessage (so it shows up in the same admin inbox as contact-form
// messages) and every admin gets emailed the transcript to follow up with
// the person directly. A true live chat (with a queue, presence, and a
// dedicated admin-side inbox UI) is a much bigger, separate feature — this
// is the practical version that actually ships today.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`support-escalate:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests — please try again later." }, { status: 429 });

  const session = await auth();
  const { transcript } = await request.json();

  if (!Array.isArray(transcript) || transcript.length === 0) {
    return NextResponse.json({ error: "No conversation to hand off." }, { status: 400 });
  }

  const transcriptText = transcript
    .map((t: { role: string; content: string }) => `${t.role === "user" ? "User" : "Assistant"}: ${t.content}`)
    .join("\n");

  const name = session?.user?.name ?? "Anonymous visitor";
  const email = session?.user?.email ?? "no-email-provided@unknown";

  // Stored raw — ContactMessageRow renders this as plain JSX text, which
  // React already escapes on its own; pre-escaping here would double-escape
  // and show literal "&lt;" etc. in the admin UI.
  await prisma.contactMessage.create({
    data: { name, email, message: `[Escalated from AI Help widget]\n\n${transcriptText}` },
  });

  // The email notification below IS raw HTML, so it needs its own escaping —
  // transcript content is attacker-controlled (anyone can type anything into
  // the chat widget) and would otherwise let someone inject arbitrary
  // HTML/links into internal admin mail.
  const transcriptHtml = transcript
    .map((t: { role: string; content: string }) => `${t.role === "user" ? "User" : "Assistant"}: ${escapeHtml(t.content)}`)
    .join("\n");

  notifyAllAdmins(
    "Help widget conversation escalated to a human",
    `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(email)}) asked the Help Assistant to bring in a human.</p>
     <pre style="white-space:pre-wrap;font-family:inherit;">${transcriptHtml}</pre>
     <p>Reply directly to their email to follow up.</p>`
  ).catch((err) => console.error("Escalation notification failed:", err));

  return NextResponse.json({ message: "A team member will follow up by email shortly." });
}
