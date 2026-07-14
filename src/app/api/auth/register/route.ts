import { NextResponse } from "next/server";
import { registerUser, PasswordTooShort, EmailAlreadyExists } from "@/lib/register-user";

// POST /api/auth/register
// Creates a new user with a hashed password and emailVerified: null, then
// sends a verification link. The client does NOT sign the user in yet —
// see /verify-email/[token] for that step. See Document 06 (API Documentation).
export async function POST(request: Request) {
  try {
    const { name, email, password, role } = await request.json();

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Name, email, and password are all required." },
        { status: 400 }
      );
    }

    // Only these two are ever settable via self-service signup — PREMIUM is
    // granted by payment, never chosen at signup.
    const safeRole = role === "RECRUITER" ? "RECRUITER" : "USER";

    const user = await registerUser({ name, email, password, role: safeRole });

    return NextResponse.json(
      { id: user.id, email: user.email, requiresVerification: true },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof PasswordTooShort) {
      return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
    }
    if (err instanceof EmailAlreadyExists) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      );
    }
    console.error("Registration error:", err);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
