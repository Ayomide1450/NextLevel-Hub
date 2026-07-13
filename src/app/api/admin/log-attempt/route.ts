import { NextResponse } from "next/server";
import { logError } from "@/lib/error-log";

// POST /api/admin/log-attempt — { email, outcome }
// Records every admin login attempt (success, wrong password, or "valid
// account but not an admin") to the same log the Health page reads — so
// "access attempts are logged" on the admin login page is actually true,
// not just copy. Deliberately open (no auth required) since a failed
// attempt, by definition, doesn't have a valid session yet.
export async function POST(request: Request) {
  const { email, outcome } = await request.json();
  if (!email || !outcome) return NextResponse.json({ error: "email and outcome are required" }, { status: 400 });

  await logError("admin-login", `${outcome}: ${email}`);
  return NextResponse.json({ message: "Logged." });
}
