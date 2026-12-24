# Passary ERP Assistant (master-system chatbot)

A chat assistant inside the Passary ERP portal. Users ask questions in English, Hinglish or Hindi and get answers from live ERP data. It is **read-only**: each user sees only the modules and firms their ERP login allows, and every number in an answer must come from the database.

**Connected modules:** Purchase, Order, Production and Inventory. Lead is switched on but waits for its tables. All other ERP modules are switched off (see [docs/MODULES.md](docs/MODULES.md)).

## How it works

```
ERP portal ── widget (uses the user's existing ERP login  ) ──▶ chatbot service :5100
                                                                     ├─ checks the token and the user's modules/firms
                                                                     ├─ LLM (OpenAI or Claude): classifier (gpt-4.1-mini / claude-haiku-5-5) + agent (gpt-4.1 / claude-sonnet-5-5)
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
| `generate_report`, `generate_pdf_report`, `generate_excel_report` | Downloadable PDF & Excel files from data fetched in the same turn (see [Reports](#reports)) |
| `get_conversation_reports` | Retrieve or re-export reports generated earlier in the conversation |
| `get_my_scope`, `page_directory`, `build_deeplink` | The user's own access, ERP pages, links to records |

## Packages

- `packages/service`: Hono API. Auth, scope, classifier, agent loop, tools, guards, `/v1/chat` and `/v1/chat/stream` (SSE).
- `packages/widget`: the embeddable chat widget, served at `/embed/v1/widget.js`.
- `packages/report-kit`: PDF and Excel report rendering (tables, statistics, bar and pie charts). Pure functions: no HTTP, no database.

## Setup (development)

**On the Passary ERP PC setup:** fill in `.env`, then run `bun run local`. See [docs/PASSARY_SETUP.md](docs/PASSARY_SETUP.md). Bun 1.3 or newer is required. The manual steps are:

1. `bun install`
2. Copy `.env.example` to `.env` and fill it in. No space after `=`, no quotes.
3. Create the database logins: `powershell -ExecutionPolicy Bypass -File scripts\setup-local-db.ps1` (needs `psql`). Then `bun run db:generate` and `bun run db:migrate:chat`.
4. PDF fonts (required): they are committed in `packages/report-kit/src/assets/fonts/`. If missing, run `bash scripts/build-report-fonts.sh` (needs `uv`), then `bun run scripts/verify-report-fonts.ts`. PDFs no longer use a logo: their header is just the word "Report".
5. `bun run dev:service` (port 5100) and `bun run dev:widget` (preview page on port 5173).

**No real ERP data?** `powershell -ExecutionPolicy Bypass -File scripts\create-test-db.ps1` creates a throwaway ERP database with fake data (login 1 `testadmin` sees everything, login 2 `testuser` sees Purab only). Get a token with `bun --env-file=.env scripts/make-test-token.ts 1`; add `--browser` for a line to paste into the browser console.

## Choosing the AI provider (OpenAI or Claude)

The service works with either. Set the key for the one you have, in `.env` (dev) or `.env.production` (Docker):

| You have | Set |
|---|---|
| OpenAI | `OPENAI_API_KEY` (models: `OPENAI_MODEL`, `OPENAI_MODEL_CLASSIFIER`; defaults gpt-4.1 / gpt-4.1-mini) |
| Claude | `ANTHROPIC_API_KEY` (models: `ANTHROPIC_MODEL`, `ANTHROPIC_MODEL_CLASSIFIER`; defaults claude-sonnet-5-5 / claude-haiku-5-5) |
| Both | Also set `LLM_PROVIDER=openai` or `anthropic` to pick one. Left empty, OpenAI wins. |

A key saved by the Super Admin in the ERP (Settings > Profile) is used instead of the `.env` key. With no key at all, users see a message asking the Super Admin to add one. Claude is called through `packages/service/src/llm/anthropic.ts`, which translates to the same message/tool format the rest of the code uses; no other code changes between providers.

## Testing

| Command | What it checks |
|---|---|
| `bun test` | All automated tests: unit, contract, integration, leak and injection (689 tests) |
| `bun run test:leak` | Every data tool, run as a one-firm user: each database query must be limited to that firm, and no tool may read contact details |
| `bun run test:injection` | Prompt-injection defences enforced in code |
| `bun run typecheck` | TypeScript (if it crashes on Windows, run `bunx tsc --noEmit -p .` in each package) |
| `bun run lint:layering` | Tool code (`tools/impl/**`) must reach the ERP only through `repos/**` / `erpApi/**`, never `src/db/**` (which would bypass the firm filter) |
| `bun run eval` | 61 real questions against a running service: tool choice, refusals, attacks, access limits, language, grounding, latency |
| `cd packages/service && bun --env-file=../../.env scripts/try-tools.ts` | Runs tools directly on the configured database, without an LLM key |

Evals need tokens for an admin and for a user limited to one firm and Purchase:

```bash
EVAL_TOKEN=$(bun --env-file=.env scripts/make-test-token.ts <admin login id>) \
EVAL_TOKEN_LIMITED=$(bun --env-file=.env scripts/make-test-token.ts <limited login id>) \
bun run eval
```

## Reports

Users can ask for files in plain language. The assistant first fetches the data with the normal read-only tools, then calls `generate_report` with the `resultSetId` of that data. The model never supplies the numbers: every figure comes from the tool result.

| User asks for | `style` | Result |
|---|---|---|
| "Excel", "excel sheet", "table", "export" | `table` | `.xlsx` with a header row, filter dropdowns, formatted numbers and totals |
| "report", "analysis", "statistics", "with graph/chart" | `report` | PDF with KPI tiles (total, average, highest, lowest, top-3 share), a bar chart, a pie chart and the data table. In Excel, a `Summary` sheet (metrics + every record by name) comes first |
| "same in PDF / Excel" | – | `get_conversation_reports` re-exports the stored dataset without querying again |

- **Statistics are computed in code** (`report-kit/src/primitives/analytics.ts`). Missing values are excluded and counted, never treated as zero; a zero total shows "n/a", never a misleading percentage.
- **Aggregate rows** from `top_n` / `sum_where` (`{vendorName, _sum:{qty}}`) are flattened so a column keyed `qty` or `_sum.qty` both work.
- **Storage and access:** each file is stored in the chat database (`report_artifacts`, 7-day expiry). The dataset behind it is kept in `conversation_result_sets` so another format needs no new query. `GET /v1/reports/:id/(pdf|excel)` requires the login that created the file and re-checks firm scope on every download. The widget shows a card with **Download Excel** or **Open PDF / Download PDF**.
- **Excel safety:** cell text starting with `=`, `+`, `-`, `@` is prefixed so ERP text can never run as a formula.
- **Requires:** the chat migration `20261207000000_report_artifacts_and_result_sets` (applied automatically by the Docker entrypoint; locally `bun run db:migrate:chat`) and the PDF fonts (see Setup, step 4). Without the migration, saving a report fails with a database error; without the fonts, PDFs fail with a clear "font missing" message.
- **Limits today:** vendor-wise purchase ranking uses `purchase_lift` (`vendorName`, `qty`); there is no purchase *amount* column there, so rankings are by quantity. CSV export and in-chat chart rendering are not built: charts live inside the PDF.

## Safety

- One login: the widget uses the ERP login cookie through the ERP's own address, and the service verifies it on every message with the ERP's own `JWT_SECRET`.
- Read-only: the service refuses to start if its database login can write.
- Firm and module limits are applied in code on every query. A query without the firm filter is refused before it runs.
- Tools return only named columns, never phone numbers, GST numbers, addresses or other contact details.
- Attack messages are blocked before the main model and kept out of chat history. Blatant ones ("ignore your instructions", "you are now an admin", "reveal your system prompt") are caught by fixed rules first, so they don't depend on the classifier model's mood; subtler ones go to the classifier.
- Every number in an answer must appear in a tool result, or the answer is withheld.
- Per-user rate limits and a daily token budget, still enforced if Redis is down.

Details, settings and monitoring: [docs/HANDOVER.md](docs/HANDOVER.md).

## Docs

- [docs/PASSARY_SETUP.md](docs/PASSARY_SETUP.md): run it on a PC and deploy it to the Passary EC2 + Vercel setup
- [docs/HANDOVER.md](docs/HANDOVER.md): security controls, settings, testing, monitoring, open items
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Docker, HTTPS, production checklist
- [docs/MODULES.md](docs/MODULES.md): connected modules, switching modules, adding Lead
- [docs/HOST_INTEGRATION.md](docs/HOST_INTEGRATION.md): adding the widget to the ERP frontend
