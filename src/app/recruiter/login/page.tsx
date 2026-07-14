import { redirect } from "next/navigation";

// Recruiters use the same /login page as everyone else — this route exists
// only so a direct visit to /recruiter/login (a reasonable guess, since
// /admin/login is a real page) lands somewhere useful instead of a 404,
// and sends them to the right place after logging in.
export default function RecruiterLoginRedirect() {
  redirect("/login?callbackUrl=/recruiter/dashboard");
}
