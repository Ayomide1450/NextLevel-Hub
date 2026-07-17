import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/support/live-chat/start — { userName, userEmail, transcript }
// Sends an IMMEDIATE (not throttled) email — unlike error alerts, "someone
// wants to talk to a human right now" is a low-volume, time-sensitive event
// where a delay defeats the point.
export async function POST(request: Request) {
  const { userName, userEmail, transcript } = await request.json();
  if (!userName || !userEmail) {
    return NextResponse.json({ error: "Name and email are required." }, { status: 400 });
  }

  const conversation = await prisma.supportConversation.create({
    data: { userName, userEmail, transcript: transcript || null, status: "WAITING" },
  });

  const alertTo = process.env.ALERT_EMAIL;
  if (alertTo) {
    sendEmail(
      alertTo,
      `Live chat request from ${userName}`,
      `<p><strong>${userName}</strong> (${userEmail}) is waiting for a live chat.</p>
       ${transcript ? `<p><strong>Conversation so far:</strong><br>${transcript.replace(/\n/g, "<br>")}</p>` : ""}
       <p><a href="${APP_URL}/admin/live-chat">Join the conversation →</a></p>`
    ).catch(() => {});
  }

  return NextResponse.json({ conversationId: conversation.id });
}
