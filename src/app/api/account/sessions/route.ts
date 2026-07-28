import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { listTrustedDevices } from "@/lib/device-trust";

// GET /api/account/sessions — the signed-in user's own recognized/trusted
// devices, for the Settings "Trusted devices" list (see the device-trust
// flow in src/auth.ts for what "trusted" actually means here).
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const devices = await listTrustedDevices(userId);
  return NextResponse.json({ devices });
}
