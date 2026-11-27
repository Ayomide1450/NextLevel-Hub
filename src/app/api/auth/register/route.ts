import { NextResponse } from "next/server";
import { registerUser, PasswordTooWeak, EmailAlreadyExists, InvalidEmail } from "@/lib/register-user";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";
import { logError } from "@/lib/error-log";

const RATE_LIMIT = 5; // registrations per IP, per window
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

// POST /api/auth/register
// Creates a new user with a hashed password and emailVerified: null, then
// sends a verification link. The client does NOT sign the user in yet —
// see /verify-email/[token] for that step. See Document 06 (API Documentation).
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const { allowed } = await checkRateLimit(`register:${ip}`, RATE_LIMIT, RATE_WINDOW_MS);
    if (!allowed) {
      return NextResponse.json({ error: "Too many accounts created recently. Please try again later." }, { status: 429 });
    }

    const { name, email, password, role, turnstileToken, country, careerInterests, company, callbackUrl } = await request.json();

    const captchaOk = await verifyTurnstile(turnstileToken, ip);
    if (!captchaOk) {
      return NextResponse.json({ error: "CAPTCHA verification failed. Please try again." }, { status: 400 });
    }

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Name, email, and password are all required." },
        { status: 400 }
      );
    }

    // Only these two are ever settable via self-service signup — PREMIUM is
    // granted by payment, never chosen at signup.
    const safeRole = role === "RECRUITER" ? "RECRUITER" : "USER";

    const user = await registerUser({
      name,
      email,
      password,
      role: safeRole,
      country,
      careerInterests,
      company,
      verificationCallbackUrl: typeof callbackUrl === "string" ? callbackUrl : null,
    });

    return NextResponse.json(
      { id: user.id, email: user.email, requiresVerification: true },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof PasswordTooWeak) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters and include an uppercase letter, a lowercase letter, a number, and a symbol." },
        { status: 400 }
      );
    }
    if (err instanceof InvalidEmail) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    if (err instanceof EmailAlreadyExists) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      );
    }
    console.error("Registration error:", err);
    logError("api/auth/register", err);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
