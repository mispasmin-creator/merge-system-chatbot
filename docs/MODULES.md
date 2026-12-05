# Connected modules

The chatbot reads only these ERP modules:

| Module | Registry key | Tables the chatbot reads | Tools |
|---|---|---|---|
| Purchase | `purchase` | `purchase_indent`, `purchase_lift`, `purchase_purchaseReturn`, plus the indent and lift stage tables | count_where, sum_where, top_n, list_entities, pending_by_stage (indents, lifts), pending_items, stage_trace, resolve_entity |
| Order | `order` | `order_receipt`, `order_dispatch`, `order_logistic`, plus the order and dispatch stage tables | count_where, sum_where, top_n, list_entities, pending_by_stage (orders, dispatches), pending_items, resolve_entity |
| Production | `production` | `production_orders`, `production_semi_orders`, `production_crushing_runs` | count_where, sum_where, top_n, list_entities |
| Inventory | `inventory` | `inventory_stock_adjustment`, `inventory_raw_material_history`, `inventory_finished_goods_history` | count_where, sum_where, top_n, list_entities, inventory_stock (ERP API) |
| Lead | `lead` | none yet | none yet (see below) |

Shared tools that follow the same restriction: `business_summary` (one-call overview of every module the user can see), `page_directory`, `build_deeplink`, `get_my_scope`, `generate_report`.

Everything else in the ERP (Store, Payment, RM Sales, Freight Payment, Services, Repair, Checklist, HR, MIS, TAT, LTO, Petty Cash) is **switched off**. Asked about one of those, the assistant says the module isn't connected.

## How the switch works

One list controls it: `ENABLED_MODULES` in [packages/service/src/scope/enabledModules.ts](../packages/service/src/scope/enabledModules.ts).

- `resolveScope()` removes every other module from each user's access, admins included. A user whose only pages are in switched-off modules gets no access.
- The `entity` choices offered to the AI (`ENTITY_KEYS`) and `getEntityConfig()` only include enabled modules.
- Tools whose modules are all off (`payment_queue`, `service_repair_queue`) are never offered to the AI.

The code for switched-off modules is kept, not deleted. To turn one back on, add its registry key (for example `"store"`) to `ENABLED_MODULES`, then run `bun test` and `bun run eval`.

## Adding the Lead module

`lead` is already in `ENABLED_MODULES`, but it grants nothing until these exist:

1. **Tables in the ERP database.** Ask the backend team for the table names. The empty `lto_*` tables (`lto_nbd_enquiry`, `lto_nbd_offer`, `lto_call_tracker`, `lto_marketing_visit` ...) look like a "Lead to Order" module. Confirm whether Lead is these tables or a new set.
2. **Prisma models.** Add the Lead models to `prisma/erp.prisma` (copy them from the backend's schema), then run `bun run db:generate`.
3. **System registry entry.** The vendored `packages/service/src/scope/vendored/systemRegistry.js` (from the ERP frontend) must contain the Lead system and its pages, so users' `page_access` can grant it. If its key isn't `lead`, change `ENABLED_MODULES` to match.
4. **Entity allowlist.** Add the Lead tables to `ENTITY_ALLOWLIST` in `packages/service/src/tools/entityAllowlist.ts` with `system: "<lead key>"`, the firm column, and the summable, groupable, filterable and date columns. The four generic tools then work on Lead with no new code.
5. **Read access.** `sql/01-chatbot-ro-role.sql` sets default SELECT privileges for new tables. If the Lead tables were created by a different role, re-run that script.
6. **Tests and evals.** Add a case to `evals/cases.json` (the `lead-not-yet` case will then start failing on purpose, so replace it) and run `bun test` and `bun run eval`.
