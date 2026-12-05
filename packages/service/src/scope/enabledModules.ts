/**
 * The ERP modules the chatbot is allowed to read. This is the ONE switch for module coverage.
 *
 * Applied in resolveScope(): any system not listed here is removed from every user's scope,
 * including admins. Because every tool, the entity catalogue, page_directory and build_deeplink
 * all work from the scope, a disabled module is invisible everywhere at once: its tools are not
 * offered to the model, its tables are not in the catalogue, and its pages cannot be linked.
 *
 * Keys must match SYSTEM_REGISTRY (scope/vendored/systemRegistry.js). To re-enable a module
 * later (store, payment, rm-sales, freight-payment, services, repair, checklist), add its key.
 *
 * "lead" is listed ahead of time. It has no tables or registry entry yet, so today it grants
 * nothing. When the Lead module ships, see docs/MODULES.md ("Adding the Lead module").
 */
export const ENABLED_MODULES: ReadonlySet<string> = new Set(["purchase", "order", "production", "inventory", "lead"]);

/** Display names for prompts and refusals, in the order users expect to read them. */
export const ENABLED_MODULE_LABELS = ["Purchase", "Order", "Production", "Inventory", "Lead"] as const;

export function isModuleEnabled(system: string): boolean {
  return ENABLED_MODULES.has(system);
}
