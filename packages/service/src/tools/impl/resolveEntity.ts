/**
 * Routes a business ID (e.g. "RI-001", "LIFT-0042") to the model that owns it
 * by prefix, then does a firm-scoped lookup. An out-of-scope hit returns
 * `not_found`, NOT a "forbidden" error — CLAUDE.md's tool catalog is explicit
 * that this avoids an existence oracle (a "forbidden" response would let a
 * caller learn that an ID exists in another firm even though they can't see it).
 *
 * ID formats (CLAUDE.md §"Sequential business-ID formats"):
 *   RI-    PurchaseIndent      LF-    PurchaseLift        PR-    PurchasePurchaseReturn
 *   DO-    OrderReceipt        D-     OrderDispatch        LGST-  OrderLogistic (via order_logistic table)
 *   RM-    RmSalesOrder        LIFT-  StoreLift            AP-    PaymentRequest
 *   TS-    RepairTask          PN-    RepairAdvancePayment OFF-   ServiceOffer
 *   SRV-   ServiceJob          UT-    ServiceUtility
 */
import { z } from "zod";
import { registerTool } from "../registry.js";
import { applyFirmScope, applyRelationFirmScope } from "../../scope/firmScope.js";
import { ENTITY_ALLOWLIST } from "../entityAllowlist.js";
import { findManyScoped, type PrismaModelDelegate } from "../../repos/base.repo.js";

const ArgsSchema = z
  .object({
    id: z
      .string()
      .min(2)
      .max(40)
      .describe("A business ID such as RI-001, LIFT-0042, AP-01, TS-003, SRV-01."),
  })
  .strict();

interface EntityRoute {
  prefix: RegExp;
  system: string;
  pageKeyHint: string;
  model: string;
  firmField: string;
  idColumn: string;
  delegateKey: string;
  /** For models without their own firm column: relation path to the firm-bearing parent. */
  relationPath?: string[];
  /**
   * Columns returned. Fixed per model so contact details (phone/WhatsApp numbers, GST, addresses,
   * driver numbers, images) never reach the model or OpenAI.
   */
  select: string[];
}

// Delegates are resolved lazily inside the handler (erp client isn't available at module
// load time) — this table only carries the STATIC routing metadata.
// firmField is always the PRISMA CLIENT field name (firmName / firmNameMatch), never the
// @map'd DB column string — Prisma validates `where` keys against the client schema, so
// using a raw column name here (e.g. "Firm Name") would throw at query time. See the
// identical correction in scope/modelRegistry.ts's field values.
const ROUTES: EntityRoute[] = [
  { prefix: /^RI-/i, system: "purchase", pageKeyHint: "Indent", model: "PurchaseIndent", firmField: "firmName", idColumn: "indentId", delegateKey: "purchaseIndent", select: ENTITY_ALLOWLIST.purchase_indent!.defaultSelect },
  { prefix: /^LF-/i, system: "purchase", pageKeyHint: "Lift", model: "PurchaseLift", firmField: "firmName", idColumn: "liftNo", delegateKey: "purchaseLift", select: ENTITY_ALLOWLIST.purchase_lift!.defaultSelect },
  { prefix: /^PR-/i, system: "purchase", pageKeyHint: "Purchase Return", model: "PurchasePurchaseReturn", firmField: "firmName", idColumn: "purchaseReturnNo", delegateKey: "purchasePurchaseReturn", select: ["id", "purchaseReturnNo", "firmName", "partyName", "productName", "qty", "returnReason", "amount", "prApprovalStatus", "createdAt"] },
  { prefix: /^DO-/i, system: "order", pageKeyHint: "New Order", model: "OrderReceipt", firmField: "firmName", idColumn: "doNumber", delegateKey: "orderReceipt", select: ["id", "doNumber", "firmName", "partyName", "productName", "quantity", "totalPoBasicValue", "delivered", "pendingQty", "status", "logisticsStatus", "expectedDeliveryDate", "createdAt"] },
  { prefix: /^D-/i, system: "order", pageKeyHint: "dispatch planning", model: "OrderDispatch", firmField: "firmName", idColumn: "dSrNumber", delegateKey: "orderDispatch", relationPath: ["receipt"], select: ["id", "dSrNumber", "doNumber", "partyName", "productName", "qtyToBeDispatched", "dateOfDispatch", "createdAt"] },
  { prefix: /^LGST-/i, system: "order", pageKeyHint: "logistic", model: "OrderLogistic", firmField: "firmName", idColumn: "lgstSrNumber", delegateKey: "orderLogistic", relationPath: ["dispatch", "receipt"], select: ["id", "lgstSrNumber", "transporterName", "truckNo", "actualTruckQty", "createdAt"] },
  { prefix: /^RM-/i, system: "rm-sales", pageKeyHint: "Sales", model: "RmSalesOrder", firmField: "firmName", idColumn: "orderNo", delegateKey: "rmSalesOrder", select: ENTITY_ALLOWLIST.rmsales_order!.defaultSelect },
  { prefix: /^LIFT-/i, system: "store", pageKeyHint: "get-lift", model: "StoreLift", firmField: "firmNameMatch", idColumn: "liftNumber", delegateKey: "storeLift", select: ENTITY_ALLOWLIST.store_lift!.defaultSelect },
  { prefix: /^AP-/i, system: "payment", pageKeyHint: "Payment Creation", model: "PaymentRequest", firmField: "firmName", idColumn: "paymentNumber", delegateKey: "paymentRequest", select: ENTITY_ALLOWLIST.payment_request!.defaultSelect },
  { prefix: /^TS-/i, system: "repair", pageKeyHint: "Repair_Indent", model: "RepairTask", firmField: "firmName", idColumn: "taskNo", delegateKey: "repairTask", select: ENTITY_ALLOWLIST.repair_task!.defaultSelect },
  { prefix: /^PN-/i, system: "repair", pageKeyHint: "Repair_MakePayment", model: "RepairAdvancePayment", firmField: "firmName", idColumn: "paymentNo", delegateKey: "repairAdvancePayment", select: ENTITY_ALLOWLIST.repair_advance_payment!.defaultSelect },
  { prefix: /^OFF-/i, system: "services", pageKeyHint: "Services_Offers", model: "ServiceOffer", firmField: "firmName", idColumn: "offerNo", delegateKey: "serviceOffer", select: ENTITY_ALLOWLIST.service_offer!.defaultSelect },
  { prefix: /^SRV-/i, system: "services", pageKeyHint: "Services_Services", model: "ServiceJob", firmField: "firmName", idColumn: "serviceNo", delegateKey: "serviceJob", select: ENTITY_ALLOWLIST.service_job!.defaultSelect },
  { prefix: /^UT-/i, system: "services", pageKeyHint: "Services_Utility", model: "ServiceUtility", firmField: "firmName", idColumn: "utilityNo", delegateKey: "serviceUtility", select: ENTITY_ALLOWLIST.service_utility!.defaultSelect },
];

registerTool({
  name: "resolve_entity",
  description:
    "Looks up a single record by its business ID (e.g. RI-001 for a purchase indent, " +
    "LIFT-0042 for a store lift, AP-01 for a payment, SRV-01 for a service job). " +
    "Returns not_found if the ID doesn't exist OR belongs to a firm/system you can't see " +
    "— it never reveals whether an out-of-scope record exists.",
  argsSchema: ArgsSchema,
  systems: "any",
  async handler(args, ctx) {
    const route = ROUTES.find((r) => r.prefix.test(args.id));
    if (!route) {
      return { found: false, reason: "unrecognized_id_format", rowCount: 0, truncated: false };
    }

    const compositePage = `${route.system}:${route.pageKeyHint}`;
    const firms = ctx.scope.pageFirms.get(compositePage);
    if (!ctx.scope.systems.has(route.system) || !firms || firms.size === 0) {
      // No access to this system/page at all — not_found, not forbidden.
      return { found: false, reason: "not_found", rowCount: 0, truncated: false };
    }

    const erp = ctx.erp as unknown as Record<string, PrismaModelDelegate>;
    const delegate = erp[route.delegateKey];
    if (!delegate) {
      return { found: false, reason: "not_found", rowCount: 0, truncated: false };
    }

    const idWhere = { [route.idColumn]: args.id };
    const where = route.relationPath
      ? applyRelationFirmScope(route.model, route.relationPath, route.firmField, firms, ctx.scope.scopeHash, idWhere)
      : applyFirmScope(route.model, route.firmField, firms, ctx.scope.scopeHash, idWhere);

    const { rows } = await findManyScoped(delegate, route.model, where, ctx.scope.scopeHash, { take: 1, select: route.select });

    if (rows.length === 0) {
      return { found: false, reason: "not_found", rowCount: 0, truncated: false };
    }

    return {
      found: true,
      system: route.system,
      pageKeyHint: route.pageKeyHint,
      record: rows[0],
      rowCount: 1,
      truncated: false,
    };
  },
});
