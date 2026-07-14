import { auth } from "@/auth";
import { NextResponse } from "next/server";

// Protects every /app/* and /admin/* route — see Document 03 (Information
// Architecture, section 6: Access Matrix). Unauthenticated users hitting
// /app/* are sent to /login; unauthenticated users hitting /admin/* are sent
// to /admin/login instead — a separate, admin-branded entry point. Non-admins
// who ARE logged in but hit /admin/* are bounced to their own dashboard
// rather than the login page, since logging in again wouldn't help them.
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

  if (isAdminLoginRoute) {
    // Already-logged-in admins shouldn't see the login form again — send them
    // straight in. Logged-in non-admins (regular customer sessions) get
    // bounced same as any other /admin/* hit.
    if (isLoggedIn && isAdminAccount) return NextResponse.redirect(new URL("/admin", req.nextUrl.origin));
    if (isLoggedIn && !isAdminAccount) return NextResponse.redirect(new URL("/app/dashboard", req.nextUrl.origin));
    return; // not logged in — let the admin login page render
  }

  if (isAppRoute && !isLoggedIn) {
    const loginUrl = new URL("/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAdminRoute && !isLoggedIn) {
    const loginUrl = new URL("/admin/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAdminRoute && isLoggedIn && !isAdminAccount) {
    return NextResponse.redirect(new URL("/app/dashboard", req.nextUrl.origin));
  }

  if (isRecruiterRoute && !isLoggedIn) {
    const loginUrl = new URL("/login", req.nextUrl.origin);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isRecruiterRoute && isLoggedIn && role !== "RECRUITER") {
    // Logged in, but not a recruiter account — bounce to their own dashboard
    // rather than a login page that wouldn't help them.
    return NextResponse.redirect(new URL(isAdminAccount ? "/admin" : "/app/dashboard", req.nextUrl.origin));
  }
});

export const config = {
  matcher: ["/app/:path*", "/admin/:path*", "/recruiter/:path*"],
};
