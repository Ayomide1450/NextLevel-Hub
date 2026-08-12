import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/error-log";
import { getClientIp } from "@/lib/rate-limit";

export type AuditAction =
  | "EMAIL_CHANGED"
  | "PASSWORD_RESET"
  | "PAYMENT_COMPLETED"
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "TWO_FACTOR_ENABLED"
  | "TWO_FACTOR_DISABLED"
  | "ACCOUNT_DELETED"
  | "LOGOUT_EVERYWHERE"
  | "TRUSTED_DEVICE_REMOVED";

/**
 * Records a sensitive user action for later dispute resolution ("I never
 * changed my email" / "I didn't authorize that payment") — see AuditTrail in
 * schema.prisma for why this deliberately doesn't relate to User via a real
 * FK (must survive account deletion). Fire-and-forget like logError: a
 * failed audit write must never block the actual action (an email change
 * shouldn't fail just because logging it failed), but the failure itself is
 * still worth knowing about, so it goes through logError rather than being
 * silently swallowed.
 */
export async function logAuditEvent(params: {
  userId: string;
  userEmail: string;
  action: AuditAction;
  details?: string;
  request?: Request;
}): Promise<void> {
  const { userId, userEmail, action, details, request } = params;
  const ip = request ? getClientIp(request) : null;
  const userAgent = request?.headers.get("user-agent") || null;

  try {
    await prisma.auditTrail.create({
      data: { userId, userEmail, action, details, ip, userAgent },
    });
  } catch (err) {
    console.error(`Audit trail write failed for ${action} (user ${userId}):`, err);
    logError("audit-trail", err);
  }
}
