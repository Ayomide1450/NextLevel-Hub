import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { notifyAllAdmins } from "@/lib/admin-notify";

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

  await prisma.contactMessage.create({
    data: { name, email, message: `[Escalated from AI Help widget]\n\n${transcriptText}` },
  });

  notifyAllAdmins(
    "Help widget conversation escalated to a human",
    `<p><strong>${name}</strong> (${email}) asked the Help Assistant to bring in a human.</p>
     <pre style="white-space:pre-wrap;font-family:inherit;">${transcriptText}</pre>
     <p>Reply directly to their email to follow up.</p>`
  ).catch((err) => console.error("Escalation notification failed:", err));

  return NextResponse.json({ message: "A team member will follow up by email shortly." });
}
