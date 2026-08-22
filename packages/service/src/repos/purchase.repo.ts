/**
 * Purchase repo — the satellite-existence pending-stage idiom, mirroring the
 * backend's own pattern at src/order/dashboard/dashboard.controller.js:81-105
 * (`prisma.orderReceipt.count({ where: { checkPo: null } })`, then
 * `{ checkPo: { isNot: null }, receivedAccounts: null }`, etc.) but re-implemented
 * here rather than wrapped, because that endpoint has no firm filter and this
 * repo must inject one on every call.
 *
 * PurchaseIndent's chain (verified against prisma/erp.prisma): hodApproval →
 * threeParty → factoryApproval → managementApproval → generatePo →
 * arrangeLogistics → logisticsApproval → poEntry → advancePayment, plus the
 * separate lifts[] fan-out (1:N) which has its own downstream chain
 * (receipt/lab/bilty/etc.) not modeled here yet — Phase 2 covers the indent-level
 * chain only; lift-level chain is a follow-up tool.
 */
import type { PrismaClient } from "../../generated/erp-client/index.js";
import type { CanonicalFirm } from "../scope/firmAliases.js";
import { applyFirmScope } from "../scope/firmScope.js";
import { asDelegate, countScoped, findManyScoped } from "./base.repo.js";

export const PURCHASE_INDENT_STAGES = [
  { key: "hod_approval", label: "HOD Approval", relation: "hodApproval" },
  { key: "three_party", label: "Three Party", relation: "threeParty" },
  { key: "factory_approval", label: "Factory Approval", relation: "factoryApproval" },
  { key: "management_approval", label: "Management Approval", relation: "managementApproval" },
  { key: "generate_po", label: "Generate PO", relation: "generatePo" },
  { key: "arrange_logistics", label: "Arrange Logistics", relation: "arrangeLogistics" },
  { key: "logistics_approval", label: "Logistics Approval", relation: "logisticsApproval" },
  { key: "po_entry", label: "PO Entry (Tally)", relation: "poEntry" },
  { key: "advance_payment", label: "Advance Payment", relation: "advancePayment" },
] as const;

export type PurchaseIndentStageKey = (typeof PURCHASE_INDENT_STAGES)[number]["key"];

export interface StageCount {
  stageKey: string;
  label: string;
  pendingCount: number;
}

/**
 * For each stage in the chain, counts indents that have COMPLETED the previous
 * stage but NOT yet completed this one — the exact satellite-existence pattern.
 * The very first stage (hod_approval) has no "previous" satellite, so its
 * pending count is simply "hodApproval is null" over ALL in-scope indents.
 */
export async function purchaseIndentPendingByStage(
  prisma: PrismaClient,
  firms: Iterable<CanonicalFirm>,
  scopeHash: string
): Promise<StageCount[]> {
  const results: StageCount[] = [];

  for (let i = 0; i < PURCHASE_INDENT_STAGES.length; i++) {
    const stage = PURCHASE_INDENT_STAGES[i]!;
    const prevStage = i > 0 ? PURCHASE_INDENT_STAGES[i - 1] : null;

    const whereClause: Record<string, unknown> = {
      [stage.relation]: null,
    };
    if (prevStage) {
      whereClause[prevStage.relation] = { isNot: null };
    }

    const where = applyFirmScope("PurchaseIndent", "firmName", firms, scopeHash, whereClause);
    const pendingCount = await countScoped(asDelegate(prisma.purchaseIndent), "PurchaseIndent", where, scopeHash);
    results.push({ stageKey: stage.key, label: stage.label, pendingCount });
  }

  return results;
}

export interface StageTraceStep {
  stageKey: string;
  label: string;
  completed: boolean;
  /** null if not completed OR if this satellite table's updatedAt is a frontier_marker with no downstream row yet. */
  completedAt: string | null;
}

/**
 * The "kahan ruka hai" tool's data source for a single indent: walks the same
 * stage chain and reports, for each stage, whether the satellite row exists
 * and (when it does) its createdAt — which per src/order/shared/stageChain.js's
 * documented convention is the real "advanced past this stage" timestamp,
 * NOT updatedAt (see modelRegistry.ts's frontier_marker semantics).
 */
export async function purchaseIndentStageTrace(
  prisma: PrismaClient,
  indentId: number
): Promise<StageTraceStep[]> {
  const indent = await prisma.purchaseIndent.findUnique({
    where: { id: indentId },
    select: {
      hodApproval: { select: { createdAt: true } },
      threeParty: { select: { createdAt: true } },
      factoryApproval: { select: { createdAt: true } },
      managementApproval: { select: { createdAt: true } },
      generatePo: { select: { createdAt: true } },
      arrangeLogistics: { select: { createdAt: true } },
      logisticsApproval: { select: { createdAt: true } },
      poEntry: { select: { createdAt: true } },
      advancePayment: { select: { createdAt: true } },
    },
  });

  if (!indent) return [];

  return PURCHASE_INDENT_STAGES.map((stage) => {
    const satellite = (indent as Record<string, { createdAt: Date } | null>)[stage.relation];
    return {
      stageKey: stage.key,
      label: stage.label,
      completed: satellite != null,
      completedAt: satellite ? satellite.createdAt.toISOString() : null,
    };
  });
}

/** Firm-scoped list of indents currently pending at a specific stage — the drill-down for pending_items. */
export async function purchaseIndentsPendingAtStage(
  prisma: PrismaClient,
  stageKey: PurchaseIndentStageKey,
  firms: Iterable<CanonicalFirm>,
  scopeHash: string,
  take: number
) {
  const idx = PURCHASE_INDENT_STAGES.findIndex((s) => s.key === stageKey);
  if (idx === -1) throw new Error(`Unknown purchase indent stage key "${stageKey}".`);
  const stage = PURCHASE_INDENT_STAGES[idx]!;
  const prevStage = idx > 0 ? PURCHASE_INDENT_STAGES[idx - 1] : null;

  const whereClause: Record<string, unknown> = { [stage.relation]: null };
  if (prevStage) whereClause[prevStage.relation] = { isNot: null };

  const where = applyFirmScope("PurchaseIndent", "firmName", firms, scopeHash, whereClause);

  return findManyScoped(asDelegate(prisma.purchaseIndent), "PurchaseIndent", where, scopeHash, {
    select: ["id", "indentId", "firmName", "material", "quantity", "createdAt"],
    orderBy: { createdAt: "asc" },
    take,
  });
}
