import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/newsletter/unsubscribe?id=xxx — the signup row's own cuid serves
// as the unsubscribe token directly (already unguessable, no separate token
// field needed). Redirects to a simple confirmation page either way, even
// if the id doesn't exist/was already removed — an unsubscribe link should
// never show a scary error to someone just trying to opt out.
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    await prisma.newsletterSignup.deleteMany({ where: { id } });
  }
  return NextResponse.redirect(new URL("/newsletter/unsubscribed", request.url));
}
