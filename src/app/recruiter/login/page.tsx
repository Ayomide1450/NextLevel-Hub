import { redirect } from "next/navigation";
import { safeCallbackUrl } from "@/lib/safe-callback-url";

// Recruiters use the same /login page as everyone else — this route exists
// only so a direct visit to /recruiter/login (a reasonable guess, since
// /admin/login is a real page) lands somewhere useful instead of a 404,
// and sends them to the right place after logging in.
export default async function RecruiterLoginRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const callbackUrl = safeCallbackUrl(
    typeof query.callbackUrl === "string" ? query.callbackUrl : null,
    "/recruiter/dashboard"
  );
  const params = new URLSearchParams({ callbackUrl });
  const email = typeof query.email === "string" ? query.email : null;
  if (email) params.set("email", email);
  redirect(`/login?${params.toString()}`);
}
