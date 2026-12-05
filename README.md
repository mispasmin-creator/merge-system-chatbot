# Passary ERP Assistant (master-system chatbot)

A chat assistant inside the Passary ERP portal. Users ask questions in English, Hinglish or Hindi and get answers from live ERP data. It is **read-only**: each user sees only the modules and firms their ERP login allows, and every number in an answer must come from the database.

**Connected modules:** Purchase, Order, Production and Inventory. Lead is switched on but waits for its tables. All other ERP modules are switched off (see [docs/MODULES.md](docs/MODULES.md)).

## How it works

```
ERP portal ── widget (uses the user's existing ERP login token) ──▶ chatbot service :5100
                                                                     ├─ checks the token and the user's modules/firms
                                                                     ├─ OpenAI: classifier (gpt-4.1-mini) + agent (gpt-4.1)
                                                                     ├─ tools ──▶ ERP database (read-only)
                                                                     ├─ chat database (history, audit, usage)
                                                                     └─ Redis (rate limits, daily budget)
```

The AI never writes SQL. It can only call **tools**: fixed, read-only functions in `packages/service/src/tools/impl/`. Each tool applies the user's firm filter in code.

| Tool | Answers |
|---|---|
| `business_summary` | "Summary of this month": counts, totals and pending work for every module the user can see |
| `count_where`, `sum_where`, `top_n`, `list_entities` | Counts, totals, rankings and lists for any allowed table |
| `pending_by_stage`, `pending_items` | What is pending at which stage: purchase indents, purchase lifts, sales orders, dispatches |
| `resolve_entity`, `stage_trace` | Look up one record by ID (RI-, LF-, DO-, D- ...); trace an indent's approval chain |
| `inventory_stock` | Live stock from the ERP API (needs `ERP_SERVICE_TOKEN`) |
| `generate_report` | PDF report from data fetched in the same turn (needs `ERP_SERVICE_TOKEN`) |
| `get_my_scope`, `page_directory`, `build_deeplink` | The user's own access, ERP pages, links to records |

## Packages

- `packages/service`: Hono API. Auth, scope, classifier, agent loop, tools, guards, `/v1/chat` and `/v1/chat/stream` (SSE).
- `packages/widget`: the embeddable chat widget, served at `/embed/v1/widget.js`.
- `packages/report-kit`: PDF report rendering.

## Setup (development)

1. `bun install`
2. Copy `.env.example` to `.env` and fill it in. No space after `=`, no quotes.
3. Create the database logins: `powershell -ExecutionPolicy Bypass -File scripts\setup-local-db.ps1` (needs `psql`). Then `bun run db:generate` and `bun run db:migrate:chat`.
4. PDF fonts: `bash scripts/build-report-fonts.sh` (needs `uv`). Optional logo: `LOGO_SRC=/path/to/Passary.jpeg bash scripts/vendor-letterhead-logo.sh`.
5. `bun run dev:service` (port 5100) and `bun run dev:widget` (preview page on port 5173).

**No real ERP data?** `powershell -ExecutionPolicy Bypass -File scripts\create-test-db.ps1` creates a throwaway ERP database with fake data (login 1 `testadmin` sees everything, login 2 `testuser` sees Purab only). Get a token with `bun --env-file=.env scripts/make-test-token.ts 1`; add `--browser` for a line to paste into the browser console.

## Testing

| Command | What it checks |
|---|---|
| `bun test` | All automated tests: unit, contract, integration, leak and injection (617 tests) |
| `bun run test:leak` | Every data tool, run as a one-firm user: each database query must be limited to that firm, and no tool may read contact details |
| `bun run test:injection` | Prompt-injection defences enforced in code |
| `bun run typecheck` | TypeScript (if it crashes on Windows, run `bunx tsc --noEmit -p .` in each package) |
| `bun run eval` | 57 real questions against a running service: tool choice, refusals, attacks, access limits, language, grounding, latency |
| `cd packages/service && bun --env-file=../../.env scripts/try-tools.ts` | Runs tools directly on the configured database, without OpenAI |

Evals need tokens for an admin and for a user limited to one firm and Purchase:

```bash
EVAL_TOKEN=$(bun --env-file=.env scripts/make-test-token.ts <admin login id>) \
EVAL_TOKEN_LIMITED=$(bun --env-file=.env scripts/make-test-token.ts <limited login id>) \
bun run eval
```

## Safety

- One login: the widget reuses the ERP token, and the service verifies it on every message with the ERP's own `JWT_SECRET`.
- Read-only: the service refuses to start if its database login can write.
- Firm and module limits are applied in code on every query. A query without the firm filter is refused before it runs.
- Tools return only named columns, never phone numbers, GST numbers, addresses or other contact details.
- Attack messages are blocked before the main model and kept out of chat history.
- Every number in an answer must appear in a tool result, or the answer is withheld.
- Per-user rate limits and a daily token budget, still enforced if Redis is down.

Details, settings and monitoring: [docs/HANDOVER.md](docs/HANDOVER.md).

## Docs

- [docs/HANDOVER.md](docs/HANDOVER.md): security controls, settings, testing, monitoring, open items
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Docker, HTTPS, production checklist
- [docs/MODULES.md](docs/MODULES.md): connected modules, switching modules, adding Lead
- [docs/HOST_INTEGRATION.md](docs/HOST_INTEGRATION.md): adding the widget to the ERP frontend
