import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { removeTrustedDevice } from "@/lib/device-trust";

// DELETE /api/account/sessions/[id] — revokes trust for one device. This
// does NOT kill an already-active session on that device right now (JWT
// sessions are stateless and not tracked per device) — it means that
// device will have to pass email verification again next time it's used.
// For an immediate kill-switch, pair this with "Log out everywhere" — see
// removeTrustedDevice's own doc comment in src/lib/device-trust.ts.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const removed = await removeTrustedDevice(userId, id);
  if (!removed) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ removed: true });
}
