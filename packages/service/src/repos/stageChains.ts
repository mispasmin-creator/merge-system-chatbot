/**
 * Workflow stage chains for pending_by_stage / pending_items. Each stage carries its OWN
 * "pending" rule (a Prisma where fragment) rather than a generic "previous stage done, this
 * one not" rule, because the real data is not a straight line everywhere. Rules were checked
 * against the dev ERP database (production-like data) on 2026-12-05:
 *
 *   purchase_indent  strict chain (existing purchase.repo.ts rule, unchanged).
 *   order            check PO -> received accounts -> check delivery: strict (0 exceptions).
 *                    Cancelled orders (order_cancelled_at set, 292 rows) are excluded.
 *   order_dispatch   accounts approval is skipped on 17 of 2,066 dispatches, so a dispatch
 *                    counts as pending at accounts approval only if logistics hasn't started.
 *                    TC is done only when "TC Required" = Yes (769 of 777), so TC pending is
 *                    limited to those dispatches.
 *   purchase_lift    receipt -> lab -> fullkitting, but ~185 lifts skip lab and fullkitting does
 *                    not wait for lab. "Lab" pending = received, no lab, not yet fullkitted;
 *                    "Fullkitting" pending = lab done, not fullkitted. Unload approval (56), bilty
 *                    (368) and CRM (218) are optional side steps and are not stages here.
 *
 * Every query is firm-scoped through applyFirmScope / applyRelationFirmScope, and runs through
 * base.repo.ts, which refuses an unbranded (unscoped) where.
 */
import type { CanonicalFirm } from "../scope/firmAliases.js";
import { applyFirmScope, applyRelationFirmScope, type ScopedWhere } from "../scope/firmScope.js";
import { asDelegate, countScoped, findManyScoped } from "./base.repo.js";
import { PURCHASE_INDENT_STAGES } from "./purchase.repo.js";

type Where = Record<string, unknown>;

export interface StageDef {
  key: string;
  label: string;
  /** Where fragment selecting the records currently pending at this stage. */
  pending: Where;
  /** Shown to the model so it can explain the stage precisely. */
  note?: string;
}

export interface ProcessChain {
  key: string;
  label: string;
  system: string;
  model: string;
  delegateKey: string;
  /** Applied to every stage (e.g. "not cancelled"). Combined via AND so it never clobbers the firm predicate. */
  base?: Where;
  scope: (firms: Iterable<CanonicalFirm>, scopeHash: string, where: Where) => ScopedWhere;
  stages: StageDef[];
  /** Columns returned by pending_items. Kept to identifiers, names, quantities and dates: no contacts. */
  itemSelect: string[];
  orderBy: Record<string, "asc" | "desc">;
}

const done = { isNot: null } as const;

export const PROCESS_CHAINS: Record<string, ProcessChain> = {
  purchase_indent: {
    key: "purchase_indent",
    label: "Purchase indents",
    system: "purchase",
    model: "PurchaseIndent",
    delegateKey: "purchaseIndent",
    scope: (firms, hash, where) => applyFirmScope("PurchaseIndent", "firmName", firms, hash, where),
    stages: PURCHASE_INDENT_STAGES.map((s, i) => {
      const prev = i > 0 ? PURCHASE_INDENT_STAGES[i - 1] : null;
      return {
        key: s.key,
        label: s.label,
        pending: prev ? { [s.relation]: null, [prev.relation]: done } : { [s.relation]: null },
      };
    }),
    itemSelect: ["id", "indentId", "firmName", "material", "quantity", "createdAt"],
    orderBy: { createdAt: "asc" },
  },
  purchase_lift: {
    key: "purchase_lift",
    label: "Purchase lifts (material in transit / at the gate)",
    system: "purchase",
    model: "PurchaseLift",
    delegateKey: "purchaseLift",
    scope: (firms, hash, where) => applyFirmScope("PurchaseLift", "firmName", firms, hash, where),
    stages: [
      { key: "receipt", label: "Receipt", pending: { receipt: null } },
      {
        key: "lab",
        label: "Lab Test",
        pending: { receipt: done, lab: null, fullkitting: null },
        note: "Received, no lab result yet and not fullkitted. Some materials skip lab and go straight to fullkitting.",
      },
      { key: "fullkitting", label: "Fullkitting", pending: { lab: done, fullkitting: null } },
    ],
    itemSelect: ["id", "liftNo", "firmName", "vendorName", "rawMaterialName", "qty", "createdAt"],
    orderBy: { createdAt: "asc" },
  },
  order: {
    key: "order",
    label: "Sales orders",
    system: "order",
    model: "OrderReceipt",
    delegateKey: "orderReceipt",
    base: { orderCancelledAt: null },
    scope: (firms, hash, where) => applyFirmScope("OrderReceipt", "firmName", firms, hash, where),
    stages: [
      { key: "check_po", label: "Check PO", pending: { checkPo: null } },
      { key: "received_accounts", label: "Received Accounts", pending: { checkPo: done, receivedAccounts: null } },
      { key: "check_delivery", label: "Check Delivery", pending: { receivedAccounts: done, checkDelivery: null } },
    ],
    itemSelect: ["id", "doNumber", "firmName", "partyName", "productName", "quantity", "pendingQty", "createdAt"],
    orderBy: { createdAt: "asc" },
  },
  order_dispatch: {
    key: "order_dispatch",
    label: "Order dispatches",
    system: "order",
    model: "OrderDispatch",
    delegateKey: "orderDispatch",
    base: { receipt: { is: { orderCancelledAt: null } } },
    scope: (firms, hash, where) => applyRelationFirmScope("OrderDispatch", ["receipt"], "firmName", firms, hash, where),
    stages: [
      {
        key: "accounts_approval",
        label: "Accounts Approval",
        pending: { accountsApproval: null, logistic: null },
        note: "No accounts approval and logistics not started.",
      },
      { key: "logistic", label: "Logistic", pending: { accountsApproval: done, logistic: null } },
      { key: "load_material", label: "Load Material", pending: { logistic: done, loadMaterial: null } },
      { key: "wetman_entry", label: "Wetman Entry", pending: { loadMaterial: done, wetmanEntry: null } },
      { key: "invoice", label: "Invoice", pending: { wetmanEntry: done, invoice: null } },
      { key: "fullkitting", label: "Fullkitting", pending: { invoice: done, fullkitting: null } },
      {
        key: "tc",
        label: "TC (Test Certificate)",
        pending: { invoice: done, tc: null, tcRequired: { equals: "Yes", mode: "insensitive" } },
        note: "Only dispatches marked TC Required = Yes.",
      },
    ],
    itemSelect: ["id", "dSrNumber", "doNumber", "partyName", "productName", "qtyToBeDispatched", "dateOfDispatch", "createdAt"],
    orderBy: { createdAt: "asc" },
  },
};

export const PROCESS_KEYS = Object.keys(PROCESS_CHAINS) as [string, ...string[]];
export const ALL_STAGE_KEYS = [...new Set(Object.values(PROCESS_CHAINS).flatMap((c) => c.stages.map((s) => s.key)))] as [
  string,
  ...string[],
];

/** Where for one stage: the stage rule plus the chain's base condition (under AND), then firm scope. */
export function stageWhere(chain: ProcessChain, stage: StageDef, firms: Iterable<CanonicalFirm>, scopeHash: string): ScopedWhere {
  const where: Where = { ...stage.pending };
  if (chain.base) where.AND = [chain.base];
  return chain.scope(firms, scopeHash, where);
}

export interface StageCount {
  stageKey: string;
  label: string;
  pendingCount: number;
  note?: string;
}

export async function pendingByStage(
  erp: unknown,
  chain: ProcessChain,
  firms: CanonicalFirm[],
  scopeHash: string
): Promise<StageCount[]> {
  const delegate = asDelegate((erp as Record<string, unknown>)[chain.delegateKey]);
  const counts = await Promise.all(
    chain.stages.map((stage) => countScoped(delegate, chain.model, stageWhere(chain, stage, firms, scopeHash), scopeHash))
  );
  return chain.stages.map((stage, i) => ({
    stageKey: stage.key,
    label: stage.label,
    pendingCount: counts[i]!,
    ...(stage.note ? { note: stage.note } : {}),
  }));
}

export async function pendingAtStage(
  erp: unknown,
  chain: ProcessChain,
  stage: StageDef,
  firms: CanonicalFirm[],
  scopeHash: string,
  take: number
) {
  const delegate = asDelegate((erp as Record<string, unknown>)[chain.delegateKey]);
  return findManyScoped(delegate, chain.model, stageWhere(chain, stage, firms, scopeHash), scopeHash, {
    select: chain.itemSelect,
    orderBy: chain.orderBy,
    take,
  });
}
