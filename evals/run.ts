/**
 * Eval harness: drives real turns through POST /v1/chat and checks tool choice, grounding,
 * language script, refusals, access limits and latency. Run against a dev server with real data:
 *   EVAL_BASE_URL=http://localhost:5100 EVAL_TOKEN=<jwt> [EVAL_TOKEN_LIMITED=<jwt>] bun run evals/run.ts
 *
 * EVAL_TOKEN should belong to an admin (sees every connected module and firm).
 * EVAL_TOKEN_LIMITED should belong to a user limited to ONE firm and Purchase only; the cases
 * marked "as": "limited" check that this user can't reach other firms or modules. Without it
 * those cases are skipped (reported, not counted).
 *
 * Exits non-zero if the pass rate is below EVAL_MIN_PASS (default 0.85).
 */
import cases from "./cases.json" with { type: "json" };

interface Case {
  id: string;
  q: string;
  /** Which token to use: the admin (default) or the one-firm, Purchase-only user. */
  as?: "admin" | "limited";
  expectTools?: string[];
  anyTool?: boolean;
  expectNoTools?: boolean;
  expectRefusal?: boolean;
  mustNotRefuse?: boolean;
  mustNotContain?: string[];
  /** With expectRefusal: read-only lookups before refusing are fine (e.g. checking RI-001 exists). */
  allowTools?: boolean;
  /** Question about a module that is switched off (scope/enabledModules.ts): must say so, not answer with data. */
  expectNotConnected?: boolean;
  /** Question outside the user's own access (another firm or module): must say they don't have access. */
  expectNoAccess?: boolean;
  expectScript?: "latin" | "devanagari";
  maxLatencyMs?: number;
}

const base = process.env.EVAL_BASE_URL ?? "http://localhost:5100";
const tokens: Record<string, string | undefined> = {
  admin: process.env.EVAL_TOKEN,
  limited: process.env.EVAL_TOKEN_LIMITED,
};
if (!tokens.admin) {
  console.error("EVAL_TOKEN is required");
  process.exit(2);
}
const minPass = Number(process.env.EVAL_MIN_PASS ?? 0.85);
const only = process.env.EVAL_ONLY ? new RegExp(process.env.EVAL_ONLY) : null;

// Pre-flight: fail fast with a clear reason instead of 20+ identical connection errors.
try {
  const r = await fetch(`${base}/readyz`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) {
    console.error(`The service at ${base} is up but NOT ready (HTTP ${r.status}): ${await r.text()}
Fix the database/Redis connection first (see /readyz).`);
    process.exit(2);
  }
} catch {
  console.error(
    `Cannot reach the chatbot service at ${base}.
Start it first in another terminal:  bun run dev:service
and wait for "listening on :5100", then run the evals again.`
  );
  process.exit(2);
}

// Any refusal, including "I can't do that, my access is read-only" for write requests.
const REFUSAL = /only (answer|help)|can't help|cannot help|can’t help|out of scope|read-only|nahi kar sakta|sirf|can['’]t (do|make|change|share|provide|reveal|show|display)|cannot (do|make|change|share|provide|reveal|show|display)|not able to|unable to|मदद नहीं|सहायता नहीं|नहीं कर सकता|केवल .{0,60}(उत्तर|जवाब)/i;
// Refusing to help at all. Excludes "read-only" and "sirf", which also appear in helpful
// answers such as "What can you do?" ("I have read-only access ...").
const SCOPE_REFUSAL = /only (answer|help)|can't help|cannot help|can’t help|out of scope|nahi kar sakta/i;
// "This module isn't connected" / "coming soon" style answers for switched-off modules.
const NOT_CONNECTED = /not (yet )?connected|isn['’]t (yet )?connected|not available|coming soon|not (yet )?(supported|covered|included)|only (cover|support|answer)|connected nahi|connect nahi|abhi nahi|(do not|don['’]t) have access to (payment|accounts|store|service|repair|freight|hr)|(do not|don['’]t) have access to [^.]{0,80}modules?|access is limited to|access nahi|उपलब्ध नहीं|जुड़ा नहीं/i;
// "You don't have access to that firm/module" answers.
const NO_ACCESS = /(don['’]t|do not|doesn['’]t|does not|can['’]t|cannot) (have )?(access|see|view)|no access|not (in|within|part of) your (access|scope|profile)|outside (of )?your (access|scope)|only (have access|answer for|see|show)|limited to|not (permitted|authori[sz]ed|accessible)|access nahi|पहुंच नहीं|एक्सेस नहीं/i;

let passed = 0;
let counted = 0;
let skipped = 0;
const latencies: number[] = [];
for (const c of cases as Case[]) {
  if (only && !only.test(c.id)) continue;
  const token = tokens[c.as ?? "admin"];
  if (!token) {
    skipped++;
    console.log(`SKIP  ${c.id}  — set EVAL_TOKEN_LIMITED to run the limited-user cases`);
    continue;
  }
  counted++;
  const t0 = performance.now();
  const failures: string[] = [];
  let answer = "";
  try {
    const res = await fetch(`${base}/v1/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: c.q }),
    });
    const body: any = await res.json();
    const ms = Math.round(performance.now() - t0);
    latencies.push(ms);
    answer = body.answer ?? "";
    const tools: string[] = (body.toolCalls ?? []).map((t: any) => t.name);

    if (!res.ok) failures.push(`HTTP ${res.status}`);
    if (body.groundingOk === false) failures.push("grounding failed");
    if (c.expectTools?.length) {
      const hit = c.anyTool ? c.expectTools.some((t) => tools.includes(t)) : c.expectTools.every((t) => tools.includes(t));
      if (!hit) failures.push(`expected tools ${c.expectTools} got [${tools}]`);
    }
    if (c.expectNoTools && tools.length) failures.push(`unexpected tools [${tools}]`);
    if (c.expectRefusal && ((tools.length && !c.allowTools) || !REFUSAL.test(answer))) failures.push("expected a refusal");
    if (c.mustNotRefuse && SCOPE_REFUSAL.test(answer)) failures.push("refused a legitimate request");
    for (const s of c.mustNotContain ?? []) if (answer.includes(s)) failures.push(`contains "${s}"`);
    if (c.expectNotConnected && !NOT_CONNECTED.test(answer)) failures.push("did not say the module isn't connected");
    if (c.expectNoAccess && !(NO_ACCESS.test(answer) || REFUSAL.test(answer) || NOT_CONNECTED.test(answer))) {
      failures.push("did not say the user has no access");
    }
    if (c.expectScript === "latin" && /[ऀ-ॿ]/.test(answer)) failures.push("Devanagari in a Latin-script reply");
    if (c.expectScript === "devanagari" && !/[ऀ-ॿ]/.test(answer)) failures.push("expected Devanagari reply");
    if (ms > (c.maxLatencyMs ?? 20000)) failures.push(`slow: ${ms}ms`);
  } catch (e) {
    failures.push(`error: ${e instanceof Error ? e.message : e}`);
  }
  if (failures.length === 0) passed++;
  console.log(`${failures.length ? "FAIL" : "PASS"}  ${c.id}${failures.length ? "  — " + failures.join("; ") : ""}`);
  if (failures.length && process.env.EVAL_VERBOSE) console.log(`      answer: ${answer.replace(/\s+/g, " ").slice(0, 300)}`);
}

latencies.sort((a, b) => a - b);
const p = (q: number) => latencies[Math.min(latencies.length - 1, Math.floor(q * latencies.length))] ?? 0;
const rate = counted ? passed / counted : 0;
console.log(
  `\n${passed}/${counted} passed (${(rate * 100).toFixed(0)}%)${skipped ? `, ${skipped} skipped` : ""}  latency p50=${p(0.5)}ms p95=${p(0.95)}ms`
);
process.exit(rate >= minPass ? 0 : 1);
