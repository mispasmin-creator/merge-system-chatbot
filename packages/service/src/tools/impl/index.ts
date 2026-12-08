/**
 * Importing this module (for its side effects) registers every tool with the
 * central registry (tools/registry.ts). server.ts imports this once at boot,
 * before the first request — registerTool() throws on a duplicate name, which
 * is a cheap guard against two tools accidentally colliding.
 *
 * Add new tool files to this list as they're implemented — CLAUDE.md's build
 * order is: get_my_scope, page_directory, resolve_entity, pending_by_stage,
 * stage_trace, pending_items, build_deeplink, inventory_stock, then aggregates
 * and generate_report, then lists/trends/master data, web_search last.
 */
import "./getMyScope.js";
import "./pageDirectory.js";
import "./resolveEntity.js";
import "./pendingByStage.js";
import "./stageTrace.js";
import "./inventoryStock.js";
import "./pendingItems.js";
import "./buildDeeplink.js";
import "./paymentQueue.js";
import "./serviceRepairQueue.js";
import "./countWhere.js";
import "./sumWhere.js";
import "./topN.js";
import "./generateReport.js";
import "./generatePdfReport.js";
import "./generateExcelReport.js";
import "./getConversationReports.js";
import "./listEntities.js";
import "./businessSummary.js";
