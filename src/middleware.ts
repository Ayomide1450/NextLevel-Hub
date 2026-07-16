import { auth } from "@/auth";
import { NextResponse } from "next/server";

const DEVICE_COOKIE = "nlh_device_id";
const DEVICE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60; // 1 year

// Protects every /app/* and /admin/* route — see Document 03 (Information
// Architecture, section 6: Access Matrix). Unauthenticated users hitting
// /app/* are sent to /login; unauthenticated users hitting /admin/* are sent
// to /admin/login instead — a separate, admin-branded entry point. Non-admins
// who ARE logged in but hit /admin/* are bounced to their own dashboard
// rather than the login page, since logging in again wouldn't help them.
//
// ALSO assigns a stable, long-lived device-id cookie on every visit (see
// src/lib/device-trust.ts) — this replaced an IP-address-based fingerprint
// that turned out to be unreliable on Vercel's edge network / mobile
// carriers, which could report a different IP between two requests from the
// very same browser and once caused a legitimate user to get locked out
// entirely. A cookie is stable regardless of network changes, which is the
// actual reason Google/Facebook-style "new device" checks use one instead of
// the IP address.
export default auth((req) => {
  const isLoggedIn = !!req.auth;
  const accountType = (req.auth?.user as { accountType?: string } | undefined)?.accountType;
  const isAdminAccount = accountType === "admin";
  const role = (req.auth?.user as { role?: string } | undefined)?.role;
  const { pathname } = req.nextUrl;

  const isAdminRoute = pathname.startsWith("/admin");
  const isAdminLoginRoute = pathname === "/admin/login";
  const isAppRoute = pathname.startsWith("/app");
  const isRecruiterRoute =
    pathname.startsWith("/recruiter") && pathname !== "/recruiter/signup" && pathname !== "/recruiter/login";

  // TEMPORARY diagnostic — remove once this is resolved.
  console.log("[mw-debug] pathname:", pathname, "isLoggedIn:", isLoggedIn, "isRecruiterRoute:", isRecruiterRoute, "isAppRoute:", isAppRoute, "isAdminRoute:", isAdminRoute);

  function withDeviceCookie(response: NextResponse) {
    if (!req.cookies.get(DEVICE_COOKIE)) {
      response.cookies.set(DEVICE_COOKIE, crypto.randomUUID(), {
        httpOnly: true,
        // Hardcoding `secure: true` silently breaks this cookie entirely on
        // local HTTP dev — browsers refuse to set a Secure cookie over plain
        // HTTP, so the device-id would never persist and every local login
        // would look like a "new device." Only require it on real HTTPS.
        secure: req.nextUrl.protocol === "https:",
        sameSite: "lax",
        maxAge: DEVICE_COOKIE_MAX_AGE,
        path: "/",
      });
    }
    return response;
  }

  if (isAdminLoginRoute) {
    console.log("[mw-debug] -> isAdminLoginRoute branch");
    // Already-logged-in admins shouldn't see the login form again — send them
    // straight in. Logged-in non-admins (regular customer sessions) get
    // bounced same as any other /admin/* hit.
    if (isLoggedIn && isAdminAccount) return withDeviceCookie(NextResponse.redirect(new URL("/admin", req.nextUrl.origin)));
    if (isLoggedIn && !isAdminAccount) return withDeviceCookie(NextResponse.redirect(new URL("/app/dashboard", req.nextUrl.origin)));
    return withDeviceCookie(NextResponse.next()); // not logged in — let the admin login page render
  }

  if (isAppRoute && !isLoggedIn) {
    console.log("[mw-debug] -> isAppRoute && !isLoggedIn, redirecting to /login");
    const loginUrl = new URL("/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return withDeviceCookie(NextResponse.redirect(loginUrl));
  }

  if (isAdminRoute && !isLoggedIn) {
    console.log("[mw-debug] -> isAdminRoute && !isLoggedIn, redirecting to /admin/login");
    const loginUrl = new URL("/admin/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return withDeviceCookie(NextResponse.redirect(loginUrl));
  }

  if (isAdminRoute && isLoggedIn && !isAdminAccount) {
    console.log("[mw-debug] -> isAdminRoute && isLoggedIn && !isAdminAccount, redirecting to /app/dashboard");
    return withDeviceCookie(NextResponse.redirect(new URL("/app/dashboard", req.nextUrl.origin)));
  }

  if (isRecruiterRoute && !isLoggedIn) {
    console.log("[mw-debug] -> isRecruiterRoute && !isLoggedIn, redirecting to /login");
    const loginUrl = new URL("/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return withDeviceCookie(NextResponse.redirect(loginUrl));
  }

  if (isRecruiterRoute && isLoggedIn && role !== "RECRUITER") {
    console.log("[mw-debug] -> isRecruiterRoute && isLoggedIn && role !== RECRUITER, redirecting");
    // Logged in, but not a recruiter account — bounce to their own dashboard
    // rather than a login page that wouldn't help them.
    return withDeviceCookie(NextResponse.redirect(new URL(isAdminAccount ? "/admin" : "/app/dashboard", req.nextUrl.origin)));
  }

  console.log("[mw-debug] -> no branch matched, calling NextResponse.next()");
  return withDeviceCookie(NextResponse.next());
});

// Widened from just /app, /admin, /recruiter to run on every real page —
// the device-id cookie needs to already exist by the time someone reaches
// /login, not just after they've logged in. Excludes static assets and API
// routes for performance; those don't need the cookie assigned on their own.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
