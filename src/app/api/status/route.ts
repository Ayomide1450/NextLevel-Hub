import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isEmailConfigured } from "@/lib/email";
import { isAiConfigured } from "@/lib/ai";

export type ServiceStatus = "operational" | "degraded" | "partial_outage" | "major_outage";

// GET /api/status — public, unauthenticated. Powers the public Status page.
// Each service check is intentionally simple and fast (this needs to
// respond quickly even when something IS down) — "is the thing this
// depends on reachable/configured," not a deep functional test.
export async function GET() {
  let dbOk = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbOk = false;
  }

  const emailOk = isEmailConfigured();
  const aiOk = isAiConfigured();
  const paymentsOk = Boolean(process.env.PAYSTACK_SECRET_KEY);

  const services: { name: string; status: ServiceStatus }[] = [
    { name: "Website", status: "operational" }, // if this endpoint responds at all, this is true by definition
    { name: "Authentication", status: dbOk ? "operational" : "major_outage" },
    { name: "Signup", status: dbOk && emailOk ? "operational" : dbOk ? "degraded" : "major_outage" },
    { name: "Database", status: dbOk ? "operational" : "major_outage" },
    { name: "Email Service", status: emailOk ? "operational" : "partial_outage" },
    { name: "AI Assistant", status: aiOk ? "operational" : "partial_outage" },
    { name: "Resume Builder", status: dbOk && aiOk ? "operational" : dbOk ? "degraded" : "major_outage" },
    { name: "Payment System", status: paymentsOk ? "operational" : "partial_outage" },
  ];

  const overall: ServiceStatus = services.some((s) => s.status === "major_outage")
    ? "major_outage"
    : services.some((s) => s.status === "partial_outage")
    ? "partial_outage"
    : services.some((s) => s.status === "degraded")
    ? "degraded"
    : "operational";

  return NextResponse.json({ overall, services, checkedAt: new Date().toISOString() });
}
