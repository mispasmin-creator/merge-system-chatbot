// ═══════════════════════════════════════════════════════════════════════
// VENDORED COPY — DO NOT HAND-EDIT. Regenerate with
// scripts/vendor-system-registry.sh after reviewing any diff.
//
// Source:   master-system-frontend/systems/core/config/systemRegistry.js
// Git SHA:  d222fb256d68f20c6b1650c8ca5ed254fdff83de
// Vendored: 2026-12-23T08:26:57Z
//
// This is copied VERBATIM and UNMODIFIED. It is fail-open in two ways
// (documented in scope/resolveScope.ts, which is the ONLY permitted caller):
//   1. parseUserPermissions() never reads login.firm_name — a CSV/array
//      page_access defaults firms to [...ALL_FIRMS].
//   2. hasPageAccess() returns true for isAdmin OR isViewOnly, for every
//      page and every firm.
// Never import this file from anywhere except resolveScope.ts.
// ═══════════════════════════════════════════════════════════════════════

/**
 * systemRegistry.js
 *
 * Single source of truth for:
 *   - Every system's human-readable label and its page list
 *   - The master firm list used across all systems
 *
 * HOW TO READ:
 *   Each entry under SYSTEM_REGISTRY uses the same key as the Next.js
 *   basePath (e.g. "purchase" -> /purchase, "rm-sales" -> /rm-sales).
 *
 *   pages[] items each have:
 *     key   - the stepName / page_access token stored in the DB
 *     label - human-readable name shown in the UI
 *     path  - hash-router path segment (informational, not enforced here)
 *     hidden - true if the tab is not shown in the main nav (optional)
 *
 *   Source of truth for each system's pages was cross-checked against:
 *     - The *Tabs array in the corresponding app/<system>/page.tsx
 *     - The ALL_PAGES / PAGE_OPTIONS constants in each system's UserManagement
 *       / Settings component
 *
 * ALL_FIRMS:
 *   Consolidated from every FIRM_OPTIONS array found across systems.
 *   The DB login table only stores "all" for super-admin users,
 *   so this list is the frontend-canonical set.
 *
 * ADDITIVE ONLY:
 *  DO NOT modify any existing component to import from here yet.
 *  Wire up imports only after this file is reviewed and approved.
 */

// ---------------------------------------------------------------------------
// Master Firm List
// ---------------------------------------------------------------------------
// The three firms of Settings > Common Master > Firms. Screens that need the live list use useFirmNames();
// this constant is only the static default for permission helpers that cannot call a hook.
export const ALL_FIRMS = ["PMMPL", "PURAB", "RKL"];

// ---------------------------------------------------------------------------
// System Registry
// ---------------------------------------------------------------------------
export const SYSTEM_REGISTRY = {

  // PURCHASE
  // Source: app/purchase/page.tsx + systems/purchase/components/ManageUsers.jsx
  purchase: {
    label: "Purchase",
    basePath: "/purchase",
    pages: [
      { key: "purchase_dashboard",          label: "Dashboard",            path: "/dashboard" },
      { key: "Indent",                      label: "Indent",               path: "/indent" },
      { key: "HOD Approval",                label: "HOD Approval",         path: "/stock-approval" },
      { key: "Three Party",                 label: "Three Party",          path: "/three-party" },
      { key: "Factory App.",                label: "Factory App.",         path: "/factory-approval" },
      { key: "purchase_mgmt_approval",      label: "Mgmt App.",            path: "/management-approval" },
      { key: "Make PO",                     label: "Make PO",              path: "/make-po" },
      { key: "purchase_po_history",         label: "PO History",           path: "/po-history" },
      { key: "purchase_arrange_logistics",  label: "Arrange Logistics",    path: "/arrange-logistics" },
      { key: "purchase_logistics_approval", label: "Logistics App.",       path: "/logistics-approval" },
      { key: "PO Entry",                    label: "PO Entry",             path: "/po-entry" },
      { key: "Advance Payement",            label: "Advance Payment",      path: "/advance-payement" },
      { key: "Lift",                        label: "Lift",                 path: "/lift" },
      { key: "purchase_crm",                label: "CRM",                  path: "/crm" },
      { key: "Receipt",                     label: "Receipt",              path: "/receipt" },
      { key: "Lab",                         label: "Lab",                  path: "/lab" },
      { key: "Lab Report",                  label: "Lab Report",           path: "/lab-report" },
      { key: "Bilty",                       label: "Bilty",                path: "/bilty" },
      { key: "Mismatch",                    label: "Mismatch",             path: "/mismatch" },
      { key: "Purchase Return",             label: "Purchase Return",      path: "/purchase-return" },
      { key: "Purchase Return Approval",    label: "PR Approval",          path: "/purchase-return-approval" },
      // Accounts Audit is split per tab: different people handle each step, so
      // page access and MIS are given per tab. All five open the same page; it
      // shows only the tabs the user holds. "Accounts Audit" is the old
      // whole-page key, kept hidden so users not yet moved still get every tab
      // (see NEW_TO_LEGACY_KEY_MAP).
      { key: "Accounts Audit",              label: "Accounts Audit",       path: "/accounts-audit",     hidden: true },
      { key: "purchase_aa_audit",           label: "AA - Audit",           path: "/accounts-audit" },
      { key: "purchase_aa_rectify",         label: "AA - Rectify",         path: "/accounts-audit" },
      { key: "purchase_aa_reaudit",         label: "AA - Re-Audit",        path: "/accounts-audit" },
      { key: "purchase_aa_tally_entry",     label: "AA - Tally Entry",     path: "/accounts-audit" },
      { key: "purchase_aa_bill_entry",      label: "AA - Bill Received",   path: "/accounts-audit" },
      { key: "purchase_debit_note",         label: "Debit Note",           path: "/debit-note" },
      { key: "purchase_fullkitting",        label: "Fullkitting",          path: "/fullkitting" },
      { key: "Sale Of Raw Material",        label: "Sale Of Raw Material", path: "/sale-raw-material",  hidden: true },
      { key: "Rectify Mistake",             label: "Rectify Mistake",      path: "/rectify-mistake",    hidden: true },
      { key: "Final Tally Entry",           label: "Final Tally Entry",    path: "/final-tally-entry",  hidden: true },
      { key: "Rectify Mistake 2",           label: "Rectify Mistake 2",    path: "/rectify-mistake-2",  hidden: true },
      { key: "Take Entry Tally",            label: "Take Entry Tally",     path: "/take-entry-tally",   hidden: true },
      { key: "Again Auditing",              label: "Again Auditing",       path: "/again-auditing",     hidden: true },
      { key: "Tolerance",                   label: "Tolerance",            path: "/tolrance",           hidden: true },
      { key: "KYC",                         label: "KYC",                  path: "/kyc",                hidden: true },
      { key: "Vendor Payment",              label: "Vendor Payment",       path: "/vendor-payment",     hidden: true },
    ],
  },

  // ORDER
  // Source: app/order/page.tsx
  order: {
    label: "Order",
    basePath: "/order",
    pages: [
      { key: "order_dashboard",          label: "Dashboard",           path: "/dashboard" },
      { key: "New Order",                label: "Order",               path: "/order" },
      { key: "Check PO",                 label: "Check PO",            path: "/check-po" },
      { key: "received accounts",        label: "Received Accounts",   path: "/received-accounts" },
      { key: "check delivery",           label: "Check for Delivery",  path: "/check-delivery" },
      { key: "order_arrange_logistics",  label: "Arrange Logistics",   path: "/arrange-logistics" },
      { key: "order_logistics_approval", label: "Logistics Approval",  path: "/logistics-approval" },
      { key: "dispatch planning",        label: "Dispatch Planning",   path: "/dispatch-planning" },
      { key: "accounts approval",        label: "Accounts Approval",   path: "/accounts-approval" },
      { key: "logistic",                 label: "Logistic",            path: "/logistic" },
      { key: "load material",            label: "Load Material",       path: "/load-material" },
      { key: "wetman entry",             label: "Weighment Entry",     path: "/wetman-entry" },
      { key: "invoice",                  label: "Invoice",             path: "/invoice" },
      { key: "sale form 3",              label: "Sale Form 3",         path: "/sale-form-3" },
      { key: "tc",                       label: "TC",                  path: "/tc" },
      { key: "bilty update",             label: "Bilty Update",        path: "/bilty-update" },
      { key: "order_material_receipt",   label: "Material Receipt",    path: "/material-receipt" },
      { key: "order_fullkitting",        label: "Fullkitting",         path: "/fullkitting" },
      { key: "material return",          label: "Material Return",     path: "/material-return" },
      { key: "management approval",      label: "Management Approval", path: "/mgmt-approval" },
      { key: "order_debit_note",         label: "Credit Note",         path: "/debit-note" },
      { key: "return of material",       label: "Return of Material",  path: "/return-of-material" },
      { key: "retention",                label: "Retention",           path: "/retention" },
      { key: "make pi",                  label: "Make PI",             path: "/make-pi" },
      { key: "received pi payment",      label: "Received PI Payment", path: "/received-pi-payment" },
      { key: "order_crm",                label: "CRM",                 path: "/crm",                 hidden: true },
      { key: "admin",                    label: "Manage Users",        path: "/manage-users",        hidden: true },
    ],
  },

  // PRODUCTION
  // Source: app/production/page.tsx
  production: {
    label: "Production",
    basePath: "/production",
    pages: [
      { key: "Overview",                label: "Dashboard",            path: "/dashboard" },
      { key: "Orders",                  label: "Orders",               path: "/orders" },
      { key: "production_full_kitting", label: "Composition By Lab",   path: "/full-kitting" },
      { key: "PI Approval",             label: "PI Approval",          path: "/pi-approval" },
      { key: "Sample Test",             label: "Sample Test",          path: "/sample-test" },
      { key: "Management App",          label: "Management App",       path: "/management-app" },
      { key: "Job Cards",               label: "Job Cards",            path: "/job-cards" },
      { key: "Production",              label: "Production",           path: "/production-tracking" },
      { key: "Composition QC",          label: "Composition QC",       path: "/composition-qc" },
      { key: "Lab Testing 1",           label: "Lab Testing 1",        path: "/lab-testing1" },
      { key: "Lab Testing 2",           label: "Lab Testing 2",        path: "/lab-testing2" },
      { key: "Costing",                 label: "Costing",              path: "/costing" },
      { key: "production_tally",        label: "Tally",                path: "/tally" },
      { key: "production_kyc",          label: "KYC",                  path: "/kyc" },
      { key: "SF Production",           label: "SF Production",        path: "/sf-production" },
      { key: "SF Job Card",             label: "Job Card Planning",    path: "/sfjob-card" },
      { key: "SF Production Entry",     label: "Production Entry",     path: "/sfproduction-entry" },
      { key: "Crushing",                label: "Crushing",             path: "/crushing" },
      { key: "Tally Entry",             label: "Tally Entry",          path: "/tally-entry" },
      { key: "Chemical Test",           label: "Chemical Test",        path: "/chemical-test",       hidden: true },
      { key: "Management",              label: "Management Approval",  path: "/management",          hidden: true },
      { key: "Check",                   label: "Check",                path: "/check",               hidden: true },
    ],
  },

  // STORE
  // Source: app/store/page.tsx + systems/store/types/sheets.ts
  store: {
    label: "Store",
    basePath: "/store",
    pages: [
      { key: "store_dashboard",           label: "Dashboard",                         path: "/" },
      { key: "procurement-tracker",       label: "Procurement Tracker",               path: "/procurement-tracker" },
      { key: "store-issue",               label: "Store Issue",                       path: "/store-issue" },
      { key: "issue-data",                label: "Issue Data",                        path: "/Issue-data" },
      { key: "store_inventory",           label: "Inventory",                         path: "/inventory" },
      { key: "received",                  label: "Received",                          path: "/received" },
      { key: "stock",                     label: "Stock",                             path: "/stock" },
      { key: "create-indent",             label: "Create Indent",                     path: "/create-indent" },
      { key: "approve-indent",            label: "Group Indent Approval",             path: "/approve-indent" },
      { key: "vendor-rate-update",        label: "Vendor Rate Update",                path: "/vendor-rate-update" },
      { key: "technical-approval",        label: "Technical Approval",                path: "/technical-approval" },
      { key: "store_management_approval", label: "Mgmt Approval",                     path: "/management-approval" },
      { key: "pending-poss",              label: "Pending PO to be Created",          path: "/pending-poss" },
      { key: "create-po",                 label: "Create PO",                         path: "/create-po" },
      { key: "store_po_history",          label: "PO History",                        path: "/po-history" },
      { key: "get-lift",                  label: "Material Receipt / Store In",       path: "/get-lift" },
      { key: "store_store_in",            label: "HOD Check",                         path: "/store-in" },
      { key: "hod-store-check",           label: "Transporting Update",               path: "/hod-store-check" },
      { key: "store_freight_payment",     label: "Freight Payment",                   path: "/Full-Kiting" },
      { key: "store_payment_status",      label: "Process for Payment / Debit Note",  path: "/Payment-Status" },
      { key: "store_make_payment",        label: "Make Payment",                      path: "/Make-Payment" },
      { key: "quality-check",             label: "Reject For GRN",                    path: "/Quality-Check-In-Received-Item" },
      { key: "send-debit-note",           label: "Send Debit Note",                   path: "/Send-Debit-Note" },
      { key: "audit-data",                label: "Audit Data",                        path: "/audit-data" },
      { key: "bill-not-received",         label: "Bill Not Received",                 path: "/Bill-Not-Received" },
    ],
  },

  // RM SALES
  // Source: app/rm-sales/page.tsx + systems/rm-sales/lib/utils.js +
  //         systems/rm-sales/components/modules/Settings.jsx
  "rm-sales": {
    label: "RM Sales",
    basePath: "/rm-sales",
    pages: [
      { key: "rmsales_dashboard", label: "Dashboard",       path: "/" },
      { key: "Sales",             label: "Sale Orders",     path: "/sale-orders" },
      { key: "Logistics",         label: "Logistics",       path: "/logistics" },
      { key: "Accounts",          label: "Invoices",        path: "/invoices" },
      { key: "rmsales_settings",  label: "User Management", path: "/settings",  hidden: true },
      { key: "rmsales_inventory", label: "Inventory",       path: "/inventory", hidden: true },
      { key: "masters",           label: "Masters",         path: "/masters",   hidden: true },
      { key: "tracking",          label: "Tracking",        path: "/tracking",  hidden: true },
      { key: "rmsales_reports",   label: "Reports",         path: "/reports",   hidden: true },
    ],
  },

  // CHECKLIST
  // Source: app/checklist/page.tsx
  checklist: {
    label: "Checklist",
    basePath: "/checklist",
    pages: [
      { key: "checklist_dashboard", label: "Dashboard",        path: "/dashboard" },
      { key: "Assign Task",         label: "Assign Task",      path: "/assign-task" },
      { key: "Unique Task",         label: "Unique Task",      path: "/unique-task" },
      { key: "Companies",           label: "Checklist",        path: "/companies" },
      { key: "Delegation",          label: "Delegation",       path: "/delegation" },
      { key: "Verification",       label: "Verification",     path: "/verification" },
      { key: "License",             label: "License",          path: "/license" },
      { key: "Training Video",      label: "Training Video",   path: "/training-video" },
      { key: "Checklist Master",    label: "Checklist Master", path: "/checklist-master" },
    ],
  },

  // FREIGHT PAYMENT
  // Source: app/freight-payment/page.tsx +
  //         systems/freight-payment/components/UserManagement.tsx
  "freight-payment": {
    label: "Freight Payment",
    basePath: "/freight-payment",
    pages: [
      { key: "freight_dashboard",        label: "Dashboard",        path: "/" },
      { key: "freight_account_checking", label: "Account Checking", path: "/checkkitting" },
      { key: "freight_account_audit",    label: "Account Audit",    path: "/posting" },
      { key: "freight_posting",          label: "Posting",          path: "/makepayment" },
      { key: "freight_payments",         label: "Freight Payments", path: "/freight" },
      { key: "freight_route_rates",      label: "Route Rates",      path: "/routerates" },
    ],
  },

  // INVENTORY
  // Source: app/inventory/page.tsx +
  //         systems/inventory/components/modules/Settings.jsx
  inventory: {
    label: "Inventory",
    basePath: "/inventory",
    pages: [
      // One entry per page the Inventory app has (sidebar order). The firm a user may see is chosen
      // per page in User Management (each page's firm list), so pages are not split by firm.
      // The first key of each page reuses an existing key so live users keep their ticks.
      { key: "Inventory_Dashboard",             label: "Dashboard",        path: "/" },
      { key: "Inventory_RawMaterial_Purab",     label: "Raw Material",     path: "/raw-material" },
      { key: "Inventory_FinishGood_Purab",      label: "Finished Goods",   path: "/finished-good" },
      { key: "Inventory_TradingMaterial",       label: "Trading Material", path: "/trading-material" },
      { key: "Inventory_StockAdjustment_Purab", label: "Stock Adjustment", path: "/stock-adjustment" },
      { key: "Inventory_History",               label: "History",          path: "/history" },
      { key: "Inventory_Ledger",                label: "Stock Ledger",     path: "/ledger" },
      // Old per-firm / per-tab keys: hidden from User Management, but a user who still holds one
      // keeps access to that page (the sidebar matches every key with the page's path).
      { key: "Inventory_RawMaterial_Pmmpl",              label: "PMMPL Raw Material",                   path: "/raw-material",     hidden: true },
      { key: "Inventory_RawMaterial_Rkl",                label: "RKL Raw Material",                     path: "/raw-material",     hidden: true },
      { key: "Inventory_FinishGood_Pmmpl",               label: "PMMPL Finished Goods",                 path: "/finished-good",    hidden: true },
      { key: "Inventory_FinishGood_Rkl",                 label: "RKL Finished Goods",                   path: "/finished-good",    hidden: true },
      { key: "Inventory_StockAdjustment_Pmmpl",          label: "Stock Adjustment (PMMPL)",             path: "/stock-adjustment", hidden: true },
      { key: "Inventory_StockAdjustment_Rkl",            label: "Stock Adjustment (RKL)",               path: "/stock-adjustment", hidden: true },
      { key: "Inventory_StockAdjustmentTab_Adjustments", label: "Stock Adjustment - Adjustments Log",   path: "/stock-adjustment", hidden: true },
      { key: "Inventory_StockAdjustmentTab_OpStock",     label: "Stock Adjustment - Op Stock Setup",    path: "/stock-adjustment", hidden: true },
      { key: "Inventory_StockAdjustmentTab_Products",    label: "Stock Adjustment - Product Directory", path: "/stock-adjustment", hidden: true },
      // Settings has no route in the Inventory app (app/inventory/[[...slug]]/page.tsx).
      { key: "Inventory_Settings",                       label: "Settings and Page Access",             path: "/settings",         hidden: true },
    ],
  },

  // PAYMENT
  // Source: app/payment/page.tsx +
  //         systems/payment/components/modules/UserManagement.jsx
  payment: {
    label: "Payment",
    basePath: "/payment",
    pages: [
      { key: "payment_dashboard",       label: "Dashboard",        path: "/" },
      { key: "payment_creation",        label: "Payment Creation", path: "/payment-creation" },
      { key: "payment_channel_funding", label: "Channel Funding",  path: "/channel-funding" },
      { key: "payment_approval",        label: "Payment Approval", path: "/payment-approval" },
      { key: "payment_posting",         label: "Posting",          path: "/posting" },
      { key: "payment_make_payment",    label: "Make Payment",     path: "/make-payment" },
    ],
  },

  // REPAIR
  // Source: app/repair/page.tsx +
  //         systems/repair/components/modules/Users.jsx
  repair: {
    label: "Repair",
    basePath: "/repair",
    pages: [
      { key: "Repair_Dashboard",            label: "Dashboard",            path: "/" },
      { key: "Repair_Indent",               label: "Indent",               path: "/indent" },
      { key: "Repair_SentToVendor",         label: "Sent to Vendor",       path: "/sent-to-vendor" },
      { key: "Repair_ManagementApproval",   label: "Management Approval",  path: "/management-approval" },
      { key: "Repair_CheckMachine",         label: "Check Machine",        path: "/check-machine" },
      { key: "Repair_MakePayment",          label: "Make Payment",         path: "/make-payment" },
      { key: "Repair_StoreIn",              label: "Store In",             path: "/store-in" },
      { key: "Repair_Accounts",             label: "Accounts",             path: "/accounts" },
    ],
  },

  // HR
  // Source: app/hr/page.tsx + systems/hr/components/*
  hr: {
    label: "HR",
    basePath: "/hr",
    pages: [
      { key: "HR_Dashboard", label: "Dashboard", path: "/" },
      { key: "HR_OutsiderAttendance", label: "Field Attendance", path: "/outsider-attendance" },
      { key: "HR_PunchMiss", label: "Punch Miss", path: "/punch-miss" },
      { key: "HR_Leave", label: "Leave", path: "/leave" },
      { key: "HR_Holiday", label: "Holiday Working", path: "/holiday" },
      { key: "HR_HodApprovals", label: "HOD Approvals", path: "/hod-approvals" },
      { key: "HR_HrApprovals", label: "HR Approvals", path: "/hr-approvals" },
      { key: "HR_LeaveReport", label: "Leave Report", path: "/leave-report" },
      { key: "HR_Attendance", label: "Attendance", path: "/attendance" },
      { key: "HR_Salary", label: "Salary Records", path: "/salary" },
      { key: "HR_SalaryIncrement", label: "Salary Increment", path: "/salary-increment" },
      { key: "HR_UpcomingIncrement", label: "Upcoming Inc.", path: "/upcoming-increment" },
      { key: "HR_HiringTracker", label: "Hiring Tracker", path: "/hiring-tracker" },
      { key: "HR_Joining", label: "Joining", path: "/joining" },
      { key: "HR_LoanApplication", label: "Loan Application", path: "/loan-application" },
      { key: "HR_DirectAdvance", label: "Direct Advance", path: "/direct-advance" },
      { key: "HR_Formats", label: "Formats", path: "/formats" },
      { key: "HR_Settings", label: "Settings", path: "/settings" },
    ],
  },

  // LEAD TO ORDER (NBD / CRR)
  // Source: app/lto/page.tsx + systems/lto/pages/*
  lto: {
    label: "Lead To Order",
    basePath: "/lto",
    pages: [
      { key: "LTO_Dashboard", label: "Dashboard", path: "/" },
      { key: "LTO_NbdLead", label: "NBD Lead", path: "/leads" },
      { key: "LTO_CrrEnquiry", label: "CRR Enquiry", path: "/crr-enquiry" },
      { key: "LTO_NbdEnquiry", label: "NBD Enquiry", path: "/call-tracker" },
      { key: "LTO_Offer", label: "Offer", path: "/offer" },
      { key: "LTO_CustomerComplaint", label: "Customer Complaint", path: "/customer-complaint" },
      { key: "LTO_MarketingVisit", label: "Marketing Visit", path: "/marketing-visit-tracker" },
      { key: "LTO_OrderNotReceived", label: "Order Not Received", path: "/order-not-received-fms" },
    ],
  },

  // PETE CASH (petty cash entries -> HOD approval -> Tally verification)
  // Source: app/pete/page.tsx + systems/pete/pages/*
  pete: {
    label: "Petty Cash",
    basePath: "/pete",
    pages: [
      { key: "PETE_Dashboard", label: "Dashboard", path: "/" },
      { key: "PETE_CreateEntry", label: "Create Entry", path: "/create-entry" },
      { key: "PETE_PeteRecord", label: "Petty Cash Record", path: "/pete-record" },
      { key: "PETE_HodApproval", label: "HOD Approval", path: "/hod-approval" },
      { key: "PETE_TallyEntry", label: "Tally Entry", path: "/tally-entry" },
    ],
  },

  // MIS (weekly performance scoreboard: dashboards, department view, weekly records)
  // Source: app/mis/page.tsx + systems/mis/pages/*
  mis: {
    label: "MIS",
    basePath: "/mis",
    pages: [
      { key: "MIS_Dashboard", label: "Dashboard", path: "/" },
      { key: "MIS_Department", label: "Department", path: "/department" },
      { key: "MIS_WeeklyReport", label: "Weekly Report Record", path: "/history-commitment" },
      { key: "MIS_TodayTasks", label: "Today Tasks", path: "/today-tasks", hidden: true },
      { key: "MIS_PendingTasks", label: "Pending Tasks", path: "/pending-tasks", hidden: true },
    ],
  },

  courier: {
    label: "Courier",
    basePath: "/courier",
    pages: [
      { key: "courier_dashboard", label: "Dashboard", path: "/" },
      { key: "courier_requests", label: "Courier Request", path: "/requests" },
      { key: "courier_approval", label: "Mgmt Approval", path: "/approval" },
      { key: "courier_bills", label: "Bill Received", path: "/bills" },
      { key: "courier_payment", label: "Make Payment", path: "/payment" },
      { key: "courier_tally", label: "Tally Entry", path: "/tally" },
    ],
  },

  // TALLY — read-only data synced from Tally through the Passary Systems Tally Agent.
  // Backend: master-system-backend/src/tally (keys mirrored in src/middleware/systemPageKeys.js).
  tally: {
    label: "Tally",
    basePath: "/tally",
    pages: [
      { key: "tally_overview", label: "Overview", path: "/" },
      { key: "tally_sync", label: "Tally Sync", path: "/sync" },
      { key: "tally_ledgers", label: "Ledgers", path: "/ledgers" },
      { key: "tally_daybook", label: "Day Book", path: "/day-book" },
      { key: "tally_outstanding", label: "Receivables & Payables", path: "/outstanding" },
      { key: "tally_stock", label: "Stock Summary", path: "/stock" },
      { key: "tally_trial_balance", label: "Trial Balance", path: "/trial-balance" },
    ],
  },

  // SERVICES
  // Source: app/services/page.tsx +
  //         systems/services/components/modules/Users.jsx
  services: {
    label: "Services",
    basePath: "/services",
    pages: [
      { key: "Services_Dashboard", label: "Dashboard",        path: "/" },
      { key: "Services_Offers",    label: "Offers",           path: "/offers" },
      { key: "Services_Services",  label: "Services",         path: "/services" },
      { key: "Services_Bills",     label: "Bills",            path: "/bills" },
      { key: "Services_Tally",     label: "Tally Entry",      path: "/tally" },
      { key: "Services_Utility",   label: "Utility Payments", path: "/utility" },
    ],
  },
};

// ---------------------------------------------------------------------------
// Convenience helpers
// ---------------------------------------------------------------------------

/**
 * Returns all page keys for a given system (including hidden pages).
 * Useful for seeding page_access dropdowns.
 * @param {string} systemKey  e.g. "purchase", "rm-sales"
 * @returns {string[]}
 */
export function getPageKeys(systemKey) {
  return (SYSTEM_REGISTRY[systemKey]?.pages ?? []).map((p) => p.key);
}

/**
 * Returns only the visible (non-hidden) page objects for a system.
 * @param {string} systemKey
 * @returns {{ key: string, label: string, path: string }[]}
 */
export function getVisiblePages(systemKey) {
  return (SYSTEM_REGISTRY[systemKey]?.pages ?? []).filter((p) => !p.hidden);
}

/**
 * Page key of the page at `pathname` (e.g. "/order/check-po" -> "Check PO"), or null.
 * The longest matching basePath + page path wins.
 * @param {string} pathname
 * @returns {string|null}
 */
export function getPageKeyByPathname(pathname) {
  const path = String(pathname || "").split("?")[0].replace(/\/+$/, "") || "/";
  let best = null;
  let bestLen = -1;
  for (const sys of Object.values(SYSTEM_REGISTRY)) {
    for (const p of sys.pages || []) {
      const full = `${sys.basePath}${p.path === "/" ? "" : p.path}`.replace(/\/+$/, "") || "/";
      if ((path === full || path.startsWith(`${full}/`)) && full.length > bestLen) {
        best = p.key;
        bestLen = full.length;
      }
    }
  }
  return best;
}

/**
 * Returns the system entry matching a given basePath (e.g. "/purchase").
 * @param {string} basePath
 * @returns {{ label: string, basePath: string, pages: object[] } | undefined}
 */
export function getSystemByPath(basePath) {
  return Object.values(SYSTEM_REGISTRY).find((s) => s.basePath === basePath);
}

/**
 * Universal parser for a user's page_access field.
 * Handles:
 *  - "all", "super admin", "admin" -> full admin access across all systems
 *  - "viewonly" -> read-only access across all systems
 *  - JSON object (structured permissions: { [pageKey]: { firms, readOnly } })
/**
 * Parses firm values from various storage formats (JSON array, CSV string, single string, or "all")
 * into a canonical array of firm strings.
 *
 * @param {string|string[]|object|null} firmName
 * @returns {string[]}
 */
export const parseFirms = (firmName) => {
  if (!firmName) return [];
  if (Array.isArray(firmName)) {
    return firmName.map((f) => String(f || '').trim()).filter(Boolean);
  }
  if (typeof firmName !== 'string') return [];

  const trimmed = firmName.trim();
  if (trimmed === '') return [];
  if (trimmed.toLowerCase() === 'all') return ['all'];

  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.map((f) => String(f || '').trim()).filter(Boolean);
    }
    if (parsed && typeof parsed === 'object') {
      return Object.keys(parsed).map((f) => String(f || '').trim()).filter(Boolean);
    }
  } catch (e) {
    if (trimmed.includes(',')) {
      return trimmed.split(',').map((f) => f.trim()).filter(Boolean);
    }
    return [trimmed];
  }
  return [];
};

// Backward compatibility alias map: maps new namespaced keys to legacy un-namespaced keys
export const NEW_TO_LEGACY_KEY_MAP = {
  // Purchase
  purchase_dashboard: ["Dashboard"],
  purchase_mgmt_approval: ["Mgmt App."],
  purchase_po_history: ["PO History"],
  purchase_arrange_logistics: ["Arrange Logistics"],
  purchase_logistics_approval: ["Logistics App."],
  purchase_crm: ["CRM"],
  purchase_debit_note: ["Debit Note"],
  purchase_fullkitting: ["Fullkitting"],
  // Accounts Audit tabs: the old whole-page key still opens every tab
  purchase_aa_audit: ["Accounts Audit"],
  purchase_aa_rectify: ["Accounts Audit"],
  purchase_aa_reaudit: ["Accounts Audit"],
  purchase_aa_tally_entry: ["Accounts Audit"],
  purchase_aa_bill_entry: ["Accounts Audit"],

  // Order
  order_dashboard: ["dashboard"],
  order_arrange_logistics: ["arrange logistics"],
  order_logistics_approval: ["logistics approval"],
  order_fullkitting: ["fullkitting"],
  // Material Receipt used to be part of Bilty Update: users with Bilty Update keep it.
  order_material_receipt: ["material receipt", "bilty update"],
  order_debit_note: ["debit note"],
  order_crm: ["crm"],

  // Production
  production_full_kitting: ["Full Kitting"],
  production_tally: ["Tally"],
  production_kyc: ["KYC"],

  // Store
  store_dashboard: ["dashboard"],
  store_inventory: ["inventory"],
  store_management_approval: ["management-approval"],
  store_po_history: ["po-history"],
  store_store_in: ["store-in"],
  store_freight_payment: ["full-kiting"],
  store_payment_status: ["payment-status"],
  store_make_payment: ["make-payment"],

  // RM Sales
  rmsales_dashboard: ["Admin"],
  rmsales_inventory: ["inventory"],
  rmsales_settings: ["settings"],
  rmsales_reports: ["reports"],

  // Checklist
  checklist_dashboard: ["Dashboard"],

  // Freight Payment
  freight_dashboard: ["Dashboard"],
  freight_account_checking: ["Account Checking"],
  freight_account_audit: ["Account Audit"],
  freight_posting: ["Posting"],
  freight_payments: ["Freight"],
  freight_route_rates: ["Route Rates"],

  // Payment
  payment_dashboard: ["Dashboard"],
  payment_creation: ["Payment Creation"],
  payment_channel_funding: ["Channel Funding"],
  payment_approval: ["Payment Approval"],
  payment_posting: ["Posting"],
  payment_make_payment: ["Make Payment"],
};

/**
 * Universal parser for a user's page_access field.
 * Handles:
 *  - "all", "super admin", "admin" -> full admin access across all systems
 *  - "viewonly" -> read-only access across all systems
 *  - JSON object (structured permissions: { [pageKey]: { firms, readOnly } })
 *  - JSON array of page keys
 *  - Comma-separated string of page keys
 *
 * @param {string|object|array|null} rawAccess - The raw page_access value from the DB or user object
 * @param {string|null} [userRole] - The user's role if present
 * @returns {{
 *   isAdmin: boolean,
 *   isSuperAdmin: boolean,
 *   canEditRevert: boolean,
 *   isViewOnly: boolean,
 *   hasGranularPages: boolean,
 *   allowedPages: string[],
 *   pageFirmsMap: Record<string, { firms: string[], readOnly: boolean }>,
 *   hasPageAccess: (pageKeyOrLabel: string, firmName?: string) => boolean,
 *   pageFirmsOf: (pageKeyOrLabel: string) => string[] | null,
 *   isPageReadOnly: (pageKeyOrLabel: string) => boolean,
 * }}
 */
export function parseUserPermissions(rawAccess, userRole = "") {
  let isAdmin = false;
  let isViewOnly = false;
  let hasGranularPages = false;
  const pageFirmsMap = {};
  const allowedPages = [];

  const roleStr = String(userRole || "").trim().toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = roleStr === "super_admin" || roleStr === "superadmin";
  let canEditRevert = isSuperAdmin;

  if (rawAccess != null) {
    if (typeof rawAccess === "string") {
      const trimmed = rawAccess.trim();
      const lower = trimmed.toLowerCase();
      if (lower === "all" || lower === "super admin" || lower === "admin") {
        isAdmin = true;
        if (lower === "super admin") canEditRevert = true;
      } else if (lower === "viewonly") {
        isViewOnly = true;
      } else if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            hasGranularPages = parsed.length > 0;
            parsed.forEach((p) => {
              if (typeof p === "string") {
                allowedPages.push(p);
                pageFirmsMap[p] = { firms: [...ALL_FIRMS], readOnly: false };
              }
            });
          } else if (parsed && typeof parsed === "object") {
            const keys = Object.keys(parsed);
            hasGranularPages = keys.length > 0;
            Object.entries(parsed).forEach(([key, val]) => {
              let firms = [...ALL_FIRMS];
              let readOnly = false;
              let read = true;
              let write = true;
              let mis = false;
              if (Array.isArray(val)) {
                firms = val;
              } else if (val && typeof val === "object") {
                firms = val.firms || [...ALL_FIRMS];
                const explicitReadOnly = val.readOnly !== undefined ? !!val.readOnly : undefined;
                write = val.write !== undefined ? !!val.write : (explicitReadOnly !== undefined ? !explicitReadOnly : true);
                read = val.read !== undefined ? !!val.read : (write || explicitReadOnly !== false);
                mis = !!val.mis;
                readOnly = explicitReadOnly !== undefined ? explicitReadOnly : !write;
              }
              allowedPages.push(key);
              pageFirmsMap[key] = { firms, readOnly, read, write, mis };
            });
          }
        } catch {
          trimmed.split(",").map((p) => p.trim()).filter(Boolean).forEach((p) => {
            hasGranularPages = true;
            allowedPages.push(p);
            pageFirmsMap[p] = { firms: [...ALL_FIRMS], readOnly: false, read: true, write: true, mis: false };
          });
        }
      } else {
        trimmed.split(",").map((p) => p.trim()).filter(Boolean).forEach((p) => {
          hasGranularPages = true;
          allowedPages.push(p);
          pageFirmsMap[p] = { firms: [...ALL_FIRMS], readOnly: false, read: true, write: true, mis: false };
        });
      }
    } else if (Array.isArray(rawAccess)) {
      hasGranularPages = rawAccess.length > 0;
      rawAccess.forEach((p) => {
        if (typeof p === "string") {
          allowedPages.push(p);
          pageFirmsMap[p] = { firms: [...ALL_FIRMS], readOnly: false, read: true, write: true, mis: false };
        }
      });
    } else if (typeof rawAccess === "object") {
      const keys = Object.keys(rawAccess);
      hasGranularPages = keys.length > 0;
      Object.entries(rawAccess).forEach(([key, val]) => {
        let firms = [...ALL_FIRMS];
        let readOnly = false;
        let read = true;
        let write = true;
        let mis = false;
        if (Array.isArray(val)) {
          firms = val;
        } else if (val && typeof val === "object") {
          firms = val.firms || [...ALL_FIRMS];
          const explicitReadOnly = val.readOnly !== undefined ? !!val.readOnly : undefined;
          write = val.write !== undefined ? !!val.write : (explicitReadOnly !== undefined ? !explicitReadOnly : true);
          read = val.read !== undefined ? !!val.read : (write || explicitReadOnly !== false);
          mis = !!val.mis;
          readOnly = explicitReadOnly !== undefined ? explicitReadOnly : !write;
        }
        allowedPages.push(key);
        pageFirmsMap[key] = { firms, readOnly, read, write, mis };
      });
    }
  }

  // Check if all granular pages are read-only
  const allEntriesReadOnly =
    hasGranularPages &&
    Object.values(pageFirmsMap).length > 0 &&
    Object.values(pageFirmsMap).every((entry) => !!entry.readOnly);

  // Super Admin & Admin tier recognition
  if (isSuperAdmin || roleStr === "admin" || (!hasGranularPages && isAdmin)) {
    isAdmin = true;
  }

  // Effective View Only: either legacy string, or all granted pages have readOnly: true (and not an admin)
  const effectiveViewOnly = !isSuperAdmin && roleStr !== "admin" && (isViewOnly || allEntriesReadOnly);

  // Compute list of accessible systems ({ key, label }) from granted pages
  const canViewEntry = (entry) => entry && (entry.read !== false || !!entry.write);

  const accessibleSystems = Object.entries(SYSTEM_REGISTRY).filter(([sysKey, sysConfig]) => {
    if (isSuperAdmin || (isAdmin && !hasGranularPages)) return true;
    const pages = sysConfig.pages || [];
    return pages.some((p) => {
      if (canViewEntry(pageFirmsMap[p.key])) return true;
      if (!pageFirmsMap[p.key] && allowedPages.includes(p.key)) return true;
      const legacyAliases = NEW_TO_LEGACY_KEY_MAP[p.key];
      if (legacyAliases && legacyAliases.some((k) => canViewEntry(pageFirmsMap[k]) || (!pageFirmsMap[k] && allowedPages.includes(k)))) return true;
      return false;
    });
  }).map(([sysKey, sysConfig]) => ({ key: sysKey, label: sysConfig.label }));

  const findPageEntry = (pageKeyOrLabel) => {
    if (!pageKeyOrLabel) return null;
    if (pageFirmsMap[pageKeyOrLabel]) return pageFirmsMap[pageKeyOrLabel];
    const legacyAliases = NEW_TO_LEGACY_KEY_MAP[pageKeyOrLabel];
    if (legacyAliases && legacyAliases.length > 0) {
      for (const legacyKey of legacyAliases) {
        if (pageFirmsMap[legacyKey]) return pageFirmsMap[legacyKey];
      }
    }
    return null;
  };

  const hasPageAccess = (pageKeyOrLabel, firmName = "") => {
    if (isSuperAdmin || (isAdmin && !hasGranularPages)) return true;
    const entry = findPageEntry(pageKeyOrLabel);
    if (!entry) {
      if (allowedPages.includes(pageKeyOrLabel)) return true;
      const legacyAliases = NEW_TO_LEGACY_KEY_MAP[pageKeyOrLabel];
      if (legacyAliases && legacyAliases.some((k) => allowedPages.includes(k))) return true;
      return false;
    }
    if (!canViewEntry(entry)) return false;
    if (!firmName || firmName.toLowerCase() === "all") return true;
    const searchFirm = firmName.toLowerCase().trim();
    return (entry.firms || []).some(
      (f) => String(f).toLowerCase().trim() === "all" || String(f).toLowerCase().trim() === searchFirm
    );
  };

  // Firms set for this page in the user's page access (legacy keys included), or null when
  // the page has no own entry (then the user's global firm applies). Used to scope lists.
  const pageFirmsOf = (pageKeyOrLabel) => {
    const entry = findPageEntry(pageKeyOrLabel);
    return entry ? [...(entry.firms || [])] : null;
  };

  const isPageReadOnly = (pageKeyOrLabel) => {
    if (isSuperAdmin) return false;
    if (isAdmin && !hasGranularPages) return false;
    if (effectiveViewOnly) return true;
    const entry = findPageEntry(pageKeyOrLabel);
    return entry ? !!entry.readOnly : false;
  };

  const hasAnyMis = Object.values(pageFirmsMap).some((entry) => !!entry?.mis);

  return {
    isAdmin,
    isSuperAdmin,
    canEditRevert,
    isViewOnly: effectiveViewOnly,
    hasGranularPages,
    hasAnyMis,
    allowedPages,
    pageFirmsMap,
    accessibleSystems,
    hasPageAccess,
    pageFirmsOf,
    isPageReadOnly,
  };
}

/**
 * Groups raw firms into canonical high-level firm groups:
 * 1. Pmmpl (PMM Group) - all firms starting with PMM, plus PMM subsidiaries
 * 2. Purab
 * 3. Rkl
 * Returns an array of group names (at most 3).
 */
export function getAssignedFirmGroups(rawFirmName) {
  if (!rawFirmName) return [];

  let parsed = [];
  if (Array.isArray(rawFirmName)) {
    parsed = rawFirmName;
  } else if (typeof rawFirmName === "string") {
    const trimmed = rawFirmName.trim();
    if (trimmed === "") return [];
    if (trimmed.toLowerCase() === "all") return ["PMMPL", "PURAB", "RKL"];
    try {
      const p = JSON.parse(trimmed);
      if (Array.isArray(p)) parsed = p;
      else parsed = [trimmed];
    } catch {
      if (trimmed.includes(",")) {
        parsed = trimmed.split(",").map((f) => f.trim()).filter(Boolean);
      } else {
        parsed = [trimmed];
      }
    }
  }

  if (parsed.includes("all")) {
    return ["PMMPL", "PURAB", "RKL"];
  }

  const groups = new Set();
  parsed.forEach((f) => {
    const s = String(f || "").trim().toLowerCase();
    if (s.startsWith("pmm") || s.includes("pmm") || s === "pmmpl") {
      groups.add("PMMPL");
    } else if (s === "purab") {
      groups.add("PURAB");
    } else if (s === "rkl") {
      groups.add("RKL");
    } else if (s === "refrasynth" || s === "refratech") {
      groups.add("PMMPL");
    } else if (s) {
      groups.add(f);
    }
  });

  return Array.from(groups);
}

/**
 * Builds a structured permissions map across all 11 systems in SYSTEM_REGISTRY and 9 ALL_FIRMS.
 *
 * @param {boolean} isReadOnly
 * @returns {{ generatedPageFirms: Record<string, { firms: string[], readOnly: boolean }>, generatedPermissions: string[] }}
 */
export function buildAllSystemPermissions(isReadOnly = false) {
  const generatedPageFirms = {};
  const generatedPermissions = [];

  Object.entries(SYSTEM_REGISTRY).forEach(([sysKey, sysConfig]) => {
    const visiblePages = getVisiblePages(sysKey);

    visiblePages.forEach((page) => {
      generatedPermissions.push(page.key);

      if (sysKey === "inventory") {
        // Inventory pages are no longer split by firm, so they get every firm like other systems.
        generatedPageFirms[page.key] = {
          firms: [...ALL_FIRMS],
          readOnly: isReadOnly,
          read: true,
          write: !isReadOnly,
          mis: false,
        };
      } else {
        generatedPageFirms[page.key] = {
          firms: [...ALL_FIRMS],
          readOnly: isReadOnly,
          read: true,
          write: !isReadOnly,
          mis: false,
        };
      }
    });
  });

  return { generatedPageFirms, generatedPermissions };
}
