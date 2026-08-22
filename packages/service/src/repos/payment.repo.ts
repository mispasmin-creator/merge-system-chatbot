/**
 * PaymentRequest's `status` is the AUTHORITATIVE state (enforced transition
 * map in the backend's src/payment/shared/paymentWorkflow.service.js), not
 * derived — filter on it directly. plannedN/actualN/delayN describe timing
 * only. modelRegistry.ts declares PaymentRequest.updatedAt as
 * 'modification_time' (a real @updatedAt), unlike the frontier-marker
 * satellites in Purchase/Order/Store.
 */
import type { PrismaClient } from "../../generated/erp-client/index.js";
import type { CanonicalFirm } from "../scope/firmAliases.js";
import { applyFirmScope } from "../scope/firmScope.js";
import { asDelegate, findManyScoped } from "./base.repo.js";

export const PAYMENT_STATUSES = [
  "Draft",
  "Submitted",
  "Approved for Funding",
  "Channel Funded",
  "Approved",
  "Posted",
  "Payment Completed",
  "Rejected",
] as const;

export async function listPaymentRequests(
  prisma: PrismaClient,
  firms: Iterable<CanonicalFirm>,
  scopeHash: string,
  filters: { status?: string; stage?: string },
  take: number
) {
  const whereClause: Record<string, unknown> = {};
  if (filters.status) {
    // Case-insensitive match against the authoritative status enum values.
    whereClause.status = { equals: filters.status, mode: "insensitive" };
  }

  const where = applyFirmScope("PaymentRequest", "firmName", firms, scopeHash, whereClause);

  return findManyScoped(asDelegate(prisma.paymentRequest), "PaymentRequest", where, scopeHash, {
    select: ["id", "paymentNumber", "firmName", "fmsName", "payTo", "amount", "status", "plannedDate", "delayDays", "createdAt"],
    orderBy: { createdAt: "desc" },
    take,
  });
}
