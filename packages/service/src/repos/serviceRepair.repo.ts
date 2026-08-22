/**
 * Services (`status` default "Service Created", derived vocabulary
 * documented in the backend's serviceStatus.service.js), Repair (`status`
 * "Pending"|"Complete"), and Service Utility all use the same authoritative
 * single-status-column idiom as Payment. The per-stage statusN columns
 * (status1..status5) are sub-steps and must NOT be confused with the top-level
 * status — see modelRegistry.ts's note on RepairTask's statusN remapping.
 */
import type { PrismaClient } from "../../generated/erp-client/index.js";
import type { CanonicalFirm } from "../scope/firmAliases.js";
import { applyFirmScope } from "../scope/firmScope.js";
import { asDelegate, findManyScoped } from "./base.repo.js";

export type ServiceRepairDomain = "services" | "repair" | "utility";

const DOMAIN_CONFIG: Record<ServiceRepairDomain, { model: string; delegateKey: "serviceJob" | "repairTask" | "serviceUtility"; select: string[] }> = {
  services: {
    model: "ServiceJob",
    delegateKey: "serviceJob",
    select: ["id", "serviceNo", "firmName", "vendor", "amount", "status", "createdAt"],
  },
  repair: {
    model: "RepairTask",
    delegateKey: "repairTask",
    select: ["id", "taskNo", "firmName", "machineName", "doerName", "status", "priority", "createdAt"],
  },
  utility: {
    model: "ServiceUtility",
    delegateKey: "serviceUtility",
    select: ["id", "utilityNo", "firmName", "payTo", "amount", "createdAt"],
  },
};

export async function listServiceRepairQueue(
  prisma: PrismaClient,
  domain: ServiceRepairDomain,
  firms: Iterable<CanonicalFirm>,
  scopeHash: string,
  status: string | undefined,
  take: number
) {
  const config = DOMAIN_CONFIG[domain];
  const whereClause: Record<string, unknown> = {};
  if (status && config.select.includes("status")) {
    whereClause.status = { equals: status, mode: "insensitive" };
  }

  const where = applyFirmScope(config.model, "firmName", firms, scopeHash, whereClause);
  const erp = prisma as unknown as Record<string, unknown>;

  return findManyScoped(asDelegate(erp[config.delegateKey]), config.model, where, scopeHash, {
    select: config.select,
    orderBy: { createdAt: "desc" },
    take,
  });
}
