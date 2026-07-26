import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/html-escape";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// POST /api/support/live-chat/start — { userName, userEmail, transcript }
// Sends an IMMEDIATE (not throttled) email — unlike error alerts, "someone
// wants to talk to a human right now" is a low-volume, time-sensitive event
// where a delay defeats the point.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`live-chat-start:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests — please try again later." }, { status: 429 });

  const { userName, userEmail, transcript } = await request.json();
  if (!userName || !userEmail) {
    return NextResponse.json({ error: "Name and email are required." }, { status: 400 });
  }

  const conversation = await prisma.supportConversation.create({
    data: { userName, userEmail, transcript: transcript || null, status: "WAITING" },
  });

  // userName/transcript are unauthenticated, attacker-controlled input —
  // escaped before going into this HTML email so it can't inject arbitrary
  // HTML/links into internal admin mail.
  const alertTo = process.env.ALERT_EMAIL;
  if (alertTo) {
    sendEmail(
      alertTo,
      `Live chat request from ${escapeHtml(userName)}`,
      `<p><strong>${escapeHtml(userName)}</strong> (${escapeHtml(userEmail)}) is waiting for a live chat.</p>
       ${transcript ? `<p><strong>Conversation so far:</strong><br>${escapeHtml(transcript).replace(/\n/g, "<br>")}</p>` : ""}
       <p><a href="${APP_URL}/admin/live-chat">Join the conversation →</a></p>`
    ).catch(() => {});
  }

  return NextResponse.json({ conversationId: conversation.id });
}
