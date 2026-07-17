import { prisma } from "@/lib/prisma";

/**
 * Records an admin action for accountability — "who did what, when."
 * Fire-and-forget in spirit: a logging failure should never block the
 * actual admin action from completing, so callers should not await-and-fail
 * on this; call it after the real action already succeeded.
 */
export async function logAdminAction(params: {
  adminId: string;
  adminName: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: string;
}): Promise<void> {
  try {
    await prisma.adminAuditLog.create({ data: params });
  } catch (err) {
    console.error("Failed to write admin audit log:", err);
  }
}
