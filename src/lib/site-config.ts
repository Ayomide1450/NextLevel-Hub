import { prisma } from "@/lib/prisma";
import { cacheMaintenanceState, type MaintenanceState } from "@/lib/maintenance-cache";

function toState(row: { maintenanceMode: boolean; maintenanceMessage: string | null; updatedAt: Date; updatedByAdminName: string | null }): MaintenanceState {
  return {
    enabled: row.maintenanceMode,
    message: row.maintenanceMessage,
    updatedAt: row.updatedAt.toISOString(),
    updatedByAdminName: row.updatedByAdminName,
  };
}

/** For the admin settings page — always reads the durable DB row (Node-only; never import this from middleware). */
export async function getMaintenanceState(): Promise<MaintenanceState> {
  const row = await prisma.siteConfig.upsert({
    where: { id: "singleton" },
    update: {},
    create: { id: "singleton" },
  });
  const state = toState(row);
  // Keep the Edge mirror warm on every read too, not just on toggle — cheap
  // insurance against the cache having expired or never been populated.
  cacheMaintenanceState(state).catch((err) => console.error("Failed to mirror maintenance state to Redis:", err));
  return state;
}

/** Admin-only mutation — flips maintenance mode and refreshes the Edge-readable Redis mirror immediately, so the change takes effect without waiting on the cache TTL. */
export async function setMaintenanceState(enabled: boolean, message: string | null, adminName: string): Promise<MaintenanceState> {
  const row = await prisma.siteConfig.upsert({
    where: { id: "singleton" },
    update: { maintenanceMode: enabled, maintenanceMessage: message, updatedByAdminName: adminName },
    create: { id: "singleton", maintenanceMode: enabled, maintenanceMessage: message, updatedByAdminName: adminName },
  });
  const state = toState(row);
  await cacheMaintenanceState(state).catch((err) => console.error("Failed to mirror maintenance state to Redis:", err));
  return state;
}
