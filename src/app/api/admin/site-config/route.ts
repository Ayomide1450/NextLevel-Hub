import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getMaintenanceState, setMaintenanceState } from "@/lib/site-config";
import { logAdminAction } from "@/lib/admin-audit";

// GET/POST /api/admin/site-config — maintenance mode toggle. Master+ only:
// taking the entire site down is the highest-blast-radius action in the
// admin panel, on par with admin-account provisioning, so it gets the same
// rank floor rather than STAFF.
export async function GET() {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const state = await getMaintenanceState();
  return NextResponse.json(state);
}

export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("MASTER");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { enabled, message } = await request.json();
  if (typeof enabled !== "boolean") {
    return NextResponse.json({ error: "`enabled` must be a boolean." }, { status: 400 });
  }

  const state = await setMaintenanceState(enabled, message || null, admin.name);

  // Awaited here, unlike the fire-and-forget convention everywhere else —
  // this is the single highest-blast-radius action in the admin panel (a
  // full site takedown), and on Vercel's serverless runtime an un-awaited
  // write can be dropped if the function freezes right after the response
  // is sent. Worth the extra latency to know the log actually landed.
  await logAdminAction({
    adminId: admin.id,
    adminName: admin.name,
    action: enabled ? "ENABLE_MAINTENANCE_MODE" : "DISABLE_MAINTENANCE_MODE",
    targetType: "SiteConfig",
    targetId: "singleton",
    details: message || undefined,
  });

  return NextResponse.json(state);
}
