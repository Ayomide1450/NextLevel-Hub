import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";

const MAX_DISPLAY_NAME_LENGTH = 40;

// PATCH /api/admin/profile — { displayName } — an admin sets their own
// preferred display name (shown in team chat instead of their full legal
// name). Pass an empty string to clear it back to using `name`.
export async function PATCH(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const raw = typeof body?.displayName === "string" ? body.displayName.trim() : "";
  if (raw.length > MAX_DISPLAY_NAME_LENGTH) {
    return NextResponse.json({ error: "Display name is too long." }, { status: 400 });
  }

  const updated = await prisma.adminUser.update({
    where: { id: admin.id },
    data: { displayName: raw || null },
    select: { displayName: true },
  });

  return NextResponse.json({ displayName: updated.displayName });
}
