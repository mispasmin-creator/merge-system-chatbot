/**
 * Recursively converts Prisma result values into JSON-safe equivalents:
 *   - BigInt → string (StoreReceived.id is the one BigInt @id in the schema;
 *     JSON.stringify throws on a raw BigInt, and this must not surprise a tool
 *     author who enables that model later)
 *   - Prisma.Decimal-like objects (have a `.toFixed`/`.toString` and are not
 *     Date) → string, to avoid float rounding surprises on money columns
 *   - Date → ISO string
 * Applied to every row before it leaves repos/base.repo.ts, so tool
 * implementations never have to think about this.
 */
export function serialize<T>(value: T): T {
  return serializeInner(value) as T;
}

function serializeInner(value: unknown): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === "bigint") return value.toString();

  if (value instanceof Date) return value.toISOString();

  if (Array.isArray(value)) return value.map(serializeInner);

  if (typeof value === "object") {
    // Prisma.Decimal duck-typing: has toFixed + toString, is not a Date/Array/plain object with our own shape.
    const maybeDecimal = value as { toFixed?: unknown; toString?: unknown; constructor?: { name?: string } };
    if (
      typeof maybeDecimal.toFixed === "function" &&
      typeof maybeDecimal.toString === "function" &&
      maybeDecimal.constructor?.name === "Decimal"
    ) {
      return maybeDecimal.toString();
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = serializeInner(v);
    }
    return out;
  }

  return value;
}
