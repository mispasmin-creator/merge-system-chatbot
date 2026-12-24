/**
 * modelRegistry — one entry per Prisma model in prisma/erp.prisma.
 *
 * THE DEFAULT FOR AN UNLISTED MODEL IS REFUSE. Adding a model here is a reviewed
 * diff; forgetting one degrades to a refusal, never a leak. There must never be
 * an "unmapped → allow" code path anywhere in this service — see getModelPolicy().
 *
 * Every entry below was verified against prisma/erp.prisma directly (grep + read,
 * not inferred) — see the git history of this file for the verification commands.
 * Re-verify against scripts/vendor-erp-schema.sh's drift output before editing.
 *
 * Strategies:
 *   - direct       — model has its own firm column. `field` names it.
 *   - dual         — model has BOTH firmName and firmNameMatch with no documented
 *                    authority (StoreIndent, StoreAudit only). Resolved fail-closed:
 *                    firmName ∈ allowed AND (firmNameMatch IS NULL OR firmNameMatch ∈ allowed).
 *   - relation     — no firm column; reachable via a chain of 1:1/1:N relations to
 *                    a firm-bearing ancestor. `path` is the Prisma relation field
 *                    chain, `field` is the firm column on the FINAL model in the chain.
 *   - unscopable   — no firm column and no firm-bearing ancestor. `policy` decides
 *                    whether the model refuses outright, or is served with a caveat.
 *   - no_tenancy   — HAS a column that looks like tenancy but isn't (e.g.
 *                    StoreMaster.companyName is letterhead data). Documented so
 *                    nobody "fixes" it into a firm filter later.
 *
 * `updatedAt` semantics (declared per model where the column exists) are enforced
 * by repos/base.repo.ts, which throws if a query filters/sorts on `updatedAt`
 * against a model whose semantics are `frontier_marker` or `unused`:
 *   - frontier_marker    — stays NULL until the NEXT stage's row is created
 *                          (src/order/shared/stageChain.js). NOT a modification time.
 *   - modification_time  — a real @updatedAt (Payment/Services/Repair).
 *   - unused             — column exists but the app never gives it either meaning.
 */

export type FirmStrategy = "direct" | "dual" | "relation" | "unscopable" | "no_tenancy" | "unmapped";
export type UnscopablePolicy = "refuse" | "global_if_full_scope" | "global_with_caveat";
export type UpdatedAtSemantics = "frontier_marker" | "modification_time" | "unused";

export interface ModelPolicy {
  strategy: FirmStrategy;
  /** Firm column name on THIS model (direct/dual) or on the final model in `path` (relation). */
  field?: string;
  /** For dual strategy: both column names, first is primary. */
  fields?: [string, string];
  /** For relation strategy: Prisma relation field chain from this model to the firm-bearing ancestor. */
  path?: string[];
  /** For unscopable strategy: how to handle it. Defaults to 'refuse'. */
  policy?: UnscopablePolicy;
  /** For global_with_caveat: which columns may be returned (never amounts/counterparties). */
  allowedColumns?: string[];
  updatedAt?: UpdatedAtSemantics;
  bigIntPk?: boolean;
  /** Free-text note for reviewers — especially for no_tenancy and dual. */
  note?: string;
}

const DIRECT_MAP = (field: string, updatedAt?: UpdatedAtSemantics): ModelPolicy => ({
  strategy: "direct",
  field,
  ...(updatedAt ? { updatedAt } : {}),
});

const RELATION = (path: string[], field: string): ModelPolicy => ({
  strategy: "relation",
  path,
  field,
});

const REFUSE: ModelPolicy = { strategy: "unscopable", policy: "refuse" };

export const MODEL_REGISTRY: Record<string, ModelPolicy> = {
  // ── Auth (never queried by tools directly — resolveScope reads it once per request) ──
  Login: { strategy: "no_tenancy", note: "Never exposed to tools. firm_name here is the SUBJECT's grant, not a row filter." },

  // ── Purchase ── legacy sheet-header style: Prisma field `firmName` @map("Firm Name")
  PurchaseFirm: DIRECT_MAP("firmName"), // has poPrefix; used for PO number minting context, not a filter target itself
  PurchaseMaster: DIRECT_MAP("firmName"),
  PurchaseToleranceLimit: { strategy: "unscopable", policy: "global_if_full_scope", note: "Global tolerance limits (TL sheet) — not firm-specific in the schema." },
  PurchaseIndent: DIRECT_MAP("firmName", "frontier_marker"),
  PurchaseHodApproval: RELATION(["indent"], "firmName"),
  PurchaseThreeParty: RELATION(["indent"], "firmName"),
  PurchaseFactoryApproval: RELATION(["indent"], "firmName"),
  PurchaseManagementApproval: RELATION(["indent"], "firmName"),
  PurchaseGeneratePo: RELATION(["indent"], "firmName"),
  PurchaseArrangeLogistics: RELATION(["indent"], "firmName"),
  PurchaseLogisticsApproval: RELATION(["indent"], "firmName"),
  PurchasePoEntry: RELATION(["indent"], "firmName"),
  PurchaseAdvancePayment: RELATION(["indent"], "firmName"),
  PurchaseLift: DIRECT_MAP("firmName", "frontier_marker"),
  // New since the last vendor pass — CRM stage hangs off Lift via liftId (1:1,
  // same shape as Receipt/UnloadApproval/Lab below).
  PurchaseCrm: RELATION(["lift", "indent"], "firmName"),
  PurchaseReceipt: RELATION(["lift", "indent"], "firmName"),
  PurchaseUnloadApproval: RELATION(["lift", "indent"], "firmName"),
  PurchaseLab: RELATION(["lift", "indent"], "firmName"),
  PurchaseBilty: RELATION(["lift", "indent"], "firmName"),
  PurchaseMismatch: DIRECT_MAP("firmName"),
  PurchasePurchaseReturn: RELATION(["mismatch", "lift", "indent"], "firmName"),
  PurchasePurchaserCoordinate: RELATION(["mismatch", "lift", "indent"], "firmName"),
  // AA* satellites carry their OWN firmName copy (denormalized) per direct grep — trust the copy on the row.
  PurchaseAAAudit: DIRECT_MAP("firmName"),
  PurchaseAARectify: RELATION(["mismatch", "lift", "indent"], "firmName"),
  PurchaseAAReAudit: RELATION(["mismatch", "lift", "indent"], "firmName"),
  PurchaseAATallyEntry: RELATION(["mismatch", "lift", "indent"], "firmName"),
  PurchaseAABillEntry: RELATION(["mismatch", "lift", "indent"], "firmName"),
  PurchaseAuditHistory: DIRECT_MAP("firmName"),
  PurchaseDebitNote: DIRECT_MAP("firmName"),
  PurchaseFullkitting: RELATION(["lift", "indent"], "firmName"),

  // ── Order ── legacy sheet-header style
  OrderMaster: DIRECT_MAP("firmName"),
  OrderReceipt: DIRECT_MAP("firmName", "frontier_marker"),
  OrderCheckPo: RELATION(["receipt"], "firmName"),
  OrderReceivedAccounts: RELATION(["receipt"], "firmName"),
  OrderCheckDelivery: RELATION(["receipt"], "firmName"),
  OrderLogisticsPlan: RELATION(["receipt"], "firmName"),
  OrderLogisticsSplit: RELATION(["receipt"], "firmName"),
  OrderLogisticsApproval: RELATION(["receipt"], "firmName"),
  OrderDispatch: RELATION(["receipt"], "firmName"), // receiptId is @map("po_id") — verified column is still the FK to OrderReceipt
  OrderAccountsApproval: RELATION(["dispatch", "receipt"], "firmName"),
  OrderLogistic: RELATION(["dispatch", "receipt"], "firmName"),
  OrderLoadMaterial: RELATION(["dispatch", "receipt"], "firmName"),
  OrderWetmanEntry: RELATION(["dispatch", "receipt"], "firmName"),
  OrderInvoice: RELATION(["dispatch", "receipt"], "firmName"),
  OrderFullkitting: RELATION(["dispatch", "receipt"], "firmName"),
  OrderTc: RELATION(["dispatch", "receipt"], "firmName"),
  OrderSaleForm3: RELATION(["dispatch", "receipt"], "firmName"),
  OrderDelivery: RELATION(["dispatch", "receipt"], "firmName"),
  OrderBilty: RELATION(["delivery", "dispatch", "receipt"], "firmName"),
  OrderMaterialReceipt: { strategy: "unscopable", policy: "refuse", note: "No FK to OrderReceipt/Dispatch — only free-text orderNo/partyName. Genuinely unscopable." },
  OrderCrm: RELATION(["delivery", "dispatch", "receipt"], "firmName"),
  OrderPiRecord: DIRECT_MAP("firmName"),
  OrderPiPaymentLog: RELATION(["piRecord"], "firmName"),
  OrderPiRescheduleLog: RELATION(["piRecord"], "firmName"),
  OrderRetentionRecord: { strategy: "unscopable", policy: "refuse", note: "Only poNumber (not an FK) + amountReceived/status. No firm-bearing ancestor." },
  OrderMaterialReturn: RELATION(["dispatch", "receipt"], "firmName"),
  OrderReturnLogistics: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),
  OrderReturnReceived: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),
  OrderReturnIssueNote: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),
  OrderReturnCrm: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),
  OrderReturnManagementApproval: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),
  OrderReturnDebitNote: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),
  OrderReturnDispatch: RELATION(["materialReturn", "dispatch", "receipt"], "firmName"),

  // ── Production ── snake_case style; firm values carry the " ORDER" suffix in real data
  ProductionOrder: DIRECT_MAP("firmName", "frontier_marker"),
  // JobCard/ActualRun/Costing/QcCheckpoint updatedAt are ALSO frontier markers
  // (not just ProductionOrder) — src/production/shared/stageChain.js's
  // createStageAndStampParent/upsertStageAndStampParent stamps each of these as
  // the `parentModel` when the NEXT stage is created (job-cards.controller.js
  // stamps ProductionOrder; actual-production/production-tracking stamp
  // ProductionJobCard; pi-approval/management-review stamp ProductionCosting;
  // qc-checkpoints stamps ProductionActualRun and even chains ProductionQcCheckpoint
  // to itself for multi-step QC). RELATION strategy here is only about firm-scoping
  // (unaffected); this comment documents updatedAt semantics is on the same models.
  ProductionJobCard: { ...RELATION(["order"], "firmName"), updatedAt: "frontier_marker" },
  ProductionActualRun: { ...RELATION(["jobCard", "order"], "firmName"), updatedAt: "frontier_marker" },
  ProductionActualMaterial: RELATION(["actualRun", "jobCard", "order"], "firmName"),
  ProductionQcCheckpoint: { ...RELATION(["jobCard", "order"], "firmName"), updatedAt: "frontier_marker" },
  ProductionCosting: { ...RELATION(["order"], "firmName"), updatedAt: "frontier_marker" },
  ProductionCostingMaterial: RELATION(["costing", "order"], "firmName"),
  ProductionSampleTest: RELATION(["costing", "order"], "firmName"),
  ProductionPiApproval: RELATION(["costing", "order"], "firmName"),
  ProductionManagementReview: RELATION(["costing", "order"], "firmName"),
  ProductionFullKitting: RELATION(["order"], "firmName"),
  ProductionSemiOrder: DIRECT_MAP("firmName", "frontier_marker"),
  ProductionSemiJobCard: RELATION(["semiOrder"], "firmName"),
  ProductionSemiActualRun: RELATION(["semiJobCard", "semiOrder"], "firmName"),
  ProductionSemiActualMaterial: RELATION(["semiActualRun", "semiJobCard", "semiOrder"], "firmName"),
  ProductionCrushingItem: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["inputProductName"], note: "Global crushing-input catalogue (production_crushing_items) — no firm column anywhere in its relation graph." },
  // Upgraded from a relation chain to direct — the backend added a firmName
  // column here (migration 20260821120000_add_crushing_run_firm_name,
  // confirmed via the vendor-erp-schema.sh drift check). The relation path
  // still works as a fallback in principle, but the direct column is the
  // authoritative source now that it's populated by the app itself.
  ProductionCrushingRun: DIRECT_MAP("firmName"),
  ProductionCrushingOutput: RELATION(["crushingRun", "semiActualRun", "semiJobCard", "semiOrder"], "firmName"),
  ProductionKyc: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["productName", "alumina", "iron", "bd", "ap"], note: "Product spec/price reference table — not per-firm data, not customer KYC." },
  ProductionMaster: DIRECT_MAP("firmName"), // legacy-style map observed on ProductionMaster specifically

  // ── Store (Refrasynth) ── snake_case; firmNameMatch is the ONLY firm column for most
  StoreMaster: { strategy: "no_tenancy", note: "companyName/companyAddress/companyGstin/companyPan are LETTERHEAD data, not tenancy. Do not filter on them." },
  StoreUser: { strategy: "unscopable", policy: "refuse", note: "User/permission table — never surface credential-adjacent rows." },
  StoreIndent: { strategy: "dual", fields: ["firmName", "firmNameMatch"] },
  StoreIndentApproval: RELATION(["indent"], "firmNameMatch"),
  StoreVendorQuotation: RELATION(["indent"], "firmNameMatch"),
  StoreTechnicalApproval: RELATION(["indent"], "firmNameMatch"),
  StoreManagementApproval: RELATION(["indent"], "firmNameMatch"),
  StorePoMaster: DIRECT_MAP("firmNameMatch"),
  StoreLift: DIRECT_MAP("firmNameMatch", "frontier_marker"),
  StoreCheck: RELATION(["lift"], "firmNameMatch"),
  StoreLiftHodApproval: RELATION(["lift"], "firmNameMatch"),
  StoreRejectGrn: RELATION(["lift"], "firmNameMatch"),
  StoreFullkitting: RELATION(["lift"], "firmNameMatch"),
  StoreDebitNote: RELATION(["lift"], "firmNameMatch"),
  StoreBillNotReceived: RELATION(["lift"], "firmNameMatch"),
  StorePayment: DIRECT_MAP("firmNameMatch"),
  StoreIssue: DIRECT_MAP("firmNameMatch"),
  StoreIssueApproval: RELATION(["issue"], "firmNameMatch"),
  StoreInventory: DIRECT_MAP("firmName"),
  StoreAudit: { strategy: "dual", fields: ["firmName", "firmNameMatch"] },
  StoreRectify: RELATION(["lift"], "firmNameMatch"),
  StoreReaudit: RELATION(["lift"], "firmNameMatch"),
  StoreTallyEntry: RELATION(["lift"], "firmNameMatch"),
  StoreAgainAudit: RELATION(["lift"], "firmNameMatch"),
  StorePcReport: { strategy: "unscopable", policy: "refuse", note: "No firm column, no FK found — a precomputed report table." },
  StorePaymentHistory: { strategy: "unscopable", policy: "refuse", note: "No firm column, no FK found." },
  StoreReceived: { strategy: "unscopable", policy: "refuse", bigIntPk: true, note: "Orphan table — free-text indentNumber only, no FK. ALSO the only BigInt @id in the schema; serialize.ts must handle this even for a refused model in case it's ever enabled." },

  // ── RM Sales ── snake_case
  RmSalesParty: DIRECT_MAP("firmName"),
  RmSalesProduct: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["productName", "uom"] },
  RmSalesInventory: { strategy: "unscopable", policy: "refuse", note: "No firm column; do not conflate with firm-scoped Inventory* models." },
  RmSalesOrder: DIRECT_MAP("firmName"),
  RmSalesLogistics: RELATION(["order"], "firmName"),
  RmSalesInvoice: RELATION(["order"], "firmName"),
  RmSalesActivityLog: { strategy: "unscopable", policy: "refuse", note: "Audit log with no firm column and no FK to RmSalesOrder found." },
  RmSalesMaster: DIRECT_MAP("firmName"),

  // ── Freight Payment ── snake_case
  // updatedAt is a frontier marker: kitting.controller.js stamps
  // FreightPaymentEntry.updatedAt (+ actualAt) when the Kitting stage is marked
  // done — same "stamp the parent on next-stage creation" pattern as Purchase/
  // Order/Production. Not a real modification time.
  FreightPaymentEntry: DIRECT_MAP("firmName", "frontier_marker"),
  FreightPaymentKitting: RELATION(["entry"], "firmName"),
  FreightPaymentAudit: RELATION(["entry"], "firmName"),
  FreightPaymentPosting: RELATION(["entry"], "firmName"),
  FreightPaymentRelease: RELATION(["entry"], "firmName"),

  // ── Inventory ── snake_case; STOCK LEVELS ARE DERIVED — route through erpApi/inventory.ts, never query these directly for "current stock"
  InventoryRawMaterial: DIRECT_MAP("firmName"),
  InventoryFinishGoods: DIRECT_MAP("firmName"),
  InventoryTradingMaterial: DIRECT_MAP("firmName"),
  InventoryStockAdjustment: DIRECT_MAP("firmName"),
  InventoryRawMaterialHistory: DIRECT_MAP("firmName"),
  InventoryFinishedGoodsHistory: DIRECT_MAP("firmName"),
  // Ledger tables behind the live stock figures. No tool reads them; inventory_stock uses the ERP API.
  InventoryOpening: DIRECT_MAP("firmName"),
  InventoryStock: DIRECT_MAP("firmName"),
  InventoryLedger: { ...DIRECT_MAP("firmName"), bigIntPk: true },
  InventoryLedgerError: { ...REFUSE, bigIntPk: true },
  InventoryResyncQueue: { ...REFUSE, bigIntPk: true },

  // ── Checklist ── the ENTIRE workflow is firm-blind except Master/License
  ChecklistMaster: DIRECT_MAP("firm"),
  ChecklistDepartment: { strategy: "unscopable", policy: "global_if_full_scope", note: "No firm column. Departments are cross-firm org structure." },
  ChecklistCompany: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["name"] },
  ChecklistTaskTemplate: { strategy: "unscopable", policy: "refuse", note: "No firm column, no firm-bearing ancestor." },
  ChecklistTask: { strategy: "unscopable", policy: "refuse", note: "The core Checklist workflow table. Firm-blind by schema design — refuses under strict scoping. See CLAUDE.md open decision: the entire Checklist system may need a backend migration to become answerable." },
  ChecklistTaskHistory: { strategy: "unscopable", policy: "refuse", note: "Inherits ChecklistTask's firm-blindness via relation, but the relation itself doesn't help — the ROOT has no firm column." },
  ChecklistLicense: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["licenseName", "expiryDate"], note: "Has companyId FK to ChecklistCompany — the only relational tenant link in the schema, but Company is not one of the 9 canonical firms. Do not conflate." },
  ChecklistTrainingVideo: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["title"] },

  // ── Payment ── snake_case; persisted `status` is authoritative, plannedN/actualN for timing only
  PaymentRequest: DIRECT_MAP("firmName", "modification_time"),
  PaymentHistoryEntry: RELATION(["payment"], "firmName"),
  PaymentVendor: { strategy: "unscopable", policy: "global_with_caveat", allowedColumns: ["vendorName"], note: "Global vendor master, no firm column." },
  PaymentFmsMaster: DIRECT_MAP("firmName"),

  // ── Services ── snake_case
  // ServiceOffer/ServiceJob/ServiceUtility/ServicePayment all use Prisma's
  // real `@updatedAt` directive (verified in schema.prisma) — modification_time
  // is correct for all four, not just the two previously tagged.
  ServiceOffer: DIRECT_MAP("firmName", "modification_time"),
  ServiceJob: DIRECT_MAP("firmName", "modification_time"),
  ServiceUtility: DIRECT_MAP("firmName", "modification_time"),
  ServiceMasterDropdown: DIRECT_MAP("firmName"),
  // Previously unregistered (confirmed absent from an earlier drift review) —
  // has its own direct firmName column, no relation-scoping needed.
  ServicePayment: DIRECT_MAP("firmName", "modification_time"),

  // ── Repair ── snake_case
  RepairTask: DIRECT_MAP("firmName", "modification_time"),
  RepairAdvancePayment: DIRECT_MAP("firmName"),
  RepairMasterDropdown: DIRECT_MAP("firmName"),

  // ── Cross-cutting ── not owned by any one system
  TatMaster: { strategy: "unscopable", policy: "global_if_full_scope", note: "Global TAT (lead time) config per system/stage — not firm-specific in the schema, same shape as PurchaseToleranceLimit." },

  // ── Modules the chatbot does not read ── refused until a tool needs them and scoping is reviewed.
  // Counters and per-record planning rows.
  FreightPaymentCounter: REFUSE,
  PettyCashCounter: REFUSE,
  PurchaseStagePlan: REFUSE,
  TatCalendar: REFUSE,
  TatStagePlan: REFUSE,
  Holiday: REFUSE,
  CommonMaster: REFUSE,
  // HR: salaries, attendance and personal data.
  HrUser: REFUSE,
  HrPunchMiss: REFUSE,
  HrLeave: REFUSE,
  HrHolidayWorking: REFUSE,
  HrAttendance: REFUSE,
  HrOutsiderAttendance: REFUSE,
  HrSalaryRecord: REFUSE,
  HrSalaryIncrement: REFUSE,
  HrActualSalaryIncrement: REFUSE,
  HrJoining: REFUSE,
  HrPresentEmployee: REFUSE,
  HrHiringTracker: REFUSE,
  HrLoanApplication: REFUSE,
  HrDirectAdvance: REFUSE,
  HrOfferLetter: REFUSE,
  HrPaidLeave: REFUSE,
  HrPost: REFUSE,
  HrMaster: REFUSE,
  HrTemplate: REFUSE,
  // MIS: employee performance.
  MisEmployeeProfile: REFUSE,
  MisWeeklyCommitment: REFUSE,
  MisKpiDesignationBrief: REFUSE,
  MisKpiSystem: REFUSE,
  MisKpiSetting: REFUSE,
  MisKpiSelection: REFUSE,
  MisPageAssignment: REFUSE,
  // Lead to Order: no firm column.
  LtoFms: REFUSE,
  LtoCallTracker: REFUSE,
  LtoMaster: REFUSE,
  LtoCrrEnquiry: REFUSE,
  LtoNbdEnquiry: REFUSE,
  LtoNbdCallTracker: REFUSE,
  LtoNbdOffer: REFUSE,
  LtoNbdOrderCancel: REFUSE,
  LtoMarketingVisit: REFUSE,
  LtoComplaint: REFUSE,
  LtoOrderNotReceived: REFUSE,
  LtoSheetMeta: REFUSE,
  // Petty cash, courier and support tickets.
  PettyCashEntry: REFUSE,
  PettyCashHodApproval: REFUSE,
  PettyCashTallyVerify: REFUSE,
  PettyCashMaster: REFUSE,
  CourierRequest: REFUSE,
  CourierEvent: REFUSE,
  Ticket: REFUSE,
  // Tally: company books, scoped by Tally company rather than ERP firm.
  TallyConnection: REFUSE,
  TallyCompany: REFUSE,
  TallyTask: REFUSE,
  TallyBatch: REFUSE,
  TallyMaster: REFUSE,
  TallyVoucher: REFUSE,
  TallyVoucherEntry: REFUSE,
};

/**
 * Returns the policy for a model, defaulting to `unmapped` (refuse) for anything
 * not listed above — including any model added to the ERP schema after this
 * registry was last reviewed. THIS IS THE FAIL-CLOSED DEFAULT. Never change the
 * fallback branch to anything other than unmapped/refuse.
 */
export function getModelPolicy(modelName: string): ModelPolicy {
  return MODEL_REGISTRY[modelName] ?? { strategy: "unmapped" };
}

export function isRefused(policy: ModelPolicy): boolean {
  if (policy.strategy === "unmapped") return true;
  if (policy.strategy === "unscopable") return (policy.policy ?? "refuse") === "refuse";
  return false;
}
