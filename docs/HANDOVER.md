# Handover: Passary ERP Assistant

This document is for the team that will deploy, run and maintain the chatbot. It covers what the chatbot is, how it stays safe, how to run and test it, and what is still open.

## What it is

A chat widget inside the ERP portal. Users ask questions in English, Hinglish or Hindi. An AI model (OpenAI or Claude, your choice) answers by calling **tools**: fixed, read-only functions written in this repo. The model never writes SQL and never connects to the database itself.

It covers **Purchase, Order, Production and Inventory**. **Lead** is switched on but has no tables yet. All other ERP modules are switched off (see [MODULES.md](MODULES.md)).

```
ERP portal (browser)
  └─ widget ── sends the user's ERP login token ──▶ chatbot service (Bun + Hono, port 5100)
                                                      ├─ checks the token (same JWT_SECRET as the ERP backend)
                                                      ├─ works out the user's modules and firms (page_access, firm_name)
                                                      ├─ LLM (OpenAI or Claude): classifier (gpt-4.1-mini / claude-haiku-5-5), then the agent (gpt-4.1 / claude-sonnet-5-5)
                                                      ├─ tools ──▶ ERP database (read-only login, read-only session)
                                                      ├─ chat database (conversations, audit, usage)
                                                      └─ Redis (rate limits, daily budget)
```

There is no second login. The widget reuses the ERP login token, and the service re-checks it on every message.

## Security controls

Each control is enforced in code, and each has automated tests (`bun test`).

| Control | Where | Test |
|---|---|---|
| Valid ERP login required on every message; blocked users via the denylist | `auth/requireAuth.ts` | existing auth tests |
| Only connected modules; per-user modules and firms from `page_access` / `firm_name` | `scope/enabledModules.ts`, `scope/resolveScope.ts` | `tests/unit/scope` |
| Every query carries the user's firm filter; an unscoped query is refused before it runs | `scope/firmScope.ts`, `repos/base.repo.ts` | `tests/leak/firmIsolation.test.ts` |
| Naming another firm is refused before any query | `tools/firmsForSystem.ts` and each tool | `tests/leak` |
| Fixed list of tables and columns; tool arguments are strict (extra fields rejected) | `tools/entityAllowlist.ts`, `tools/execute.ts` | `tests/leak`, `tests/contract` |
| No tool reads whole rows or contact details (phone, WhatsApp, GST, address, driver, images) | each tool's column list | `tests/leak` ("no tool reads whole rows") |
| Read-only database: refuses to start if its login can write; read-only session | `db/erp.client.ts` (`assertReadOnlyRole`) | boot self-test |
| Attack messages ("ignore your instructions") blocked before the main model; the blocked text is kept out of chat history. Blatant phrasings are matched by deterministic rules before the classifier model runs | `llm/classify.ts` (`detectBlatantInjection`), `app.ts`, `chat/memory.ts` | `tests/injection`, `tests/unit/guard/blatantInjection.test.ts`, evals `atk-*` |
| ERP text in tool results is marked as data and scrubbed of role markers | `guard/injection.ts` | `tests/injection` |
| Result scan: blocks other firms' names and credential-like fields | `guard/outputScan.ts` | `tests/injection` |
| Every number in an answer must come from a tool result, or the answer is withheld | `guard/grounding.ts` | `tests/unit/guard` |
| Rate limits (30/min, 300/hour per user) and daily token budget, still enforced if Redis is down | `limits/` | `tests/unit/limits` |
| Every tool call and blocked attempt is logged | chat DB tables `tool_calls`, `audit_events` | |

The leak tests were checked by deliberately breaking the firm filter: 12 tests failed, and all passed again once the code was restored.

## Settings

Copy `.env.production.example` to `.env.production` and fill in every value. Never commit it.

| Setting | Meaning |
|---|---|
| `ERP_DATABASE_URL_RO` | ERP database, **`chatbot_ro` login** (never `postgres`). Keep `options=-c%20default_transaction_read_only%3Don`. For AWS RDS add `sslmode=require&sslrootcert=/app/certs/rds-global-bundle.pem` (the CA bundle is in `certs/`). |
| `CHAT_DATABASE_URL` | The chatbot's own database (`chatbot_rw` login). Must be separate from the ERP database. |
| `REDIS_URL` | Set by docker-compose. |
| `JWT_SECRET_BACKEND` | **Exactly** the ERP backend's secret, or every user gets "Session expired". |
| `LLM_PROVIDER` | `openai` or `anthropic`. Empty = auto: OpenAI if `OPENAI_API_KEY` is set, else Claude. |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_MODEL_CLASSIFIER` | OpenAI access. Defaults: gpt-4.1 and gpt-4.1-mini. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_MODEL_CLASSIFIER` | Claude access. Defaults: claude-sonnet-5-5 and claude-haiku-5-5. At least one provider key is required. |
| `API_URL_BACKEND`, `ERP_SERVICE_TOKEN` | ERP backend API, used for live stock (`inventory_stock`). Without the token, that tool doesn't work. PDF and Excel reports do not use it. |
| `FRONTEND_BASE_URL`, `CORS_ORIGINS` | The ERP portal's address. `CORS_ORIGINS` must list only the real portal origin, never `*`. |
| `DAILY_TOKEN_BUDGET_PER_USER` | Default 600,000 input + output tokens a day, about 50 typical questions (an answer averages ~10,600 tokens). |
| `MAX_TOOL_ROUNDS`, `REQUEST_TIMEOUT_MS` | Limits on one answer. |

## Run, test, deploy

| Task | Command |
|---|---|
| Install | `bun install` |
| Run locally | `bun run dev:service` (reads the root `.env`) and `bun run dev:widget` |
| All automated tests | `bun test` |
| Security tests only | `bun run test:leak` and `bun run test:injection` |
| Type check | `bun run typecheck` |
| Layering rule (tools never import `src/db/**`) | `bun run lint:layering` |
| Try tools on real data, without an LLM | `cd packages/service && bun --env-file=../../.env scripts/try-tools.ts` |
| End-to-end evals | see below |
| Deploy | [DEPLOYMENT.md](DEPLOYMENT.md) (`docker compose --env-file .env.production up -d --build`) |

**Evals** send real questions to a running service and check tool choice, refusals, access limits, language and grounding:

```bash
EVAL_TOKEN=$(bun --env-file=.env scripts/make-test-token.ts <admin login id>) \
EVAL_TOKEN_LIMITED=$(bun --env-file=.env scripts/make-test-token.ts <one-firm, Purchase-only login id>) \
bun run eval
```

`make-test-token.ts` signs a token with `JWT_SECRET_BACKEND`, so use it only against development data. The limited-user cases (`"as": "limited"`) assume a user who sees one firm and only Purchase; on the dev database that is login 330. Re-run the evals after any change to a prompt, a tool or the model.

## Common changes

- **Turn a module on or off:** edit `ENABLED_MODULES` in `packages/service/src/scope/enabledModules.ts`, then `bun test` and `bun run eval`.
- **Add Lead:** follow the six steps in [MODULES.md](MODULES.md).
- **Add a table to the generic tools:** add it to `ENTITY_ALLOWLIST` with its firm column and allowed columns. The leak tests pick it up automatically.
- **Change a workflow's pending rules:** `packages/service/src/repos/stageChains.ts`. Each stage has its own rule; the file header records how the rules were checked against real data.

## Monitoring

Useful queries on the chat database:

```sql
-- Attacks blocked and answers withheld, last 7 days
select kind, count(*) from audit_events where "createdAt" > now() - interval '7 days' group by kind;

-- Tool errors (SCOPE_VIOLATION must always be zero)
select "errorCode", count(*) from tool_calls where "errorCode" is not null group by 1;

-- Usage per user per day
select "loginId", day, requests, "tokensIn", "tokensOut" from usage_counters order by day desc, "tokensIn" desc limit 50;
```

A `SCOPE_VIOLATION` in `tool_calls` means a tool returned data outside the user's firms and the result scan stopped it. Treat it as a security incident.

## Open items

**Needed from the backend team before go-live**
1. Create the `chatbot_ro` login (`sql/01-chatbot-ro-role.sql`) and use it in `ERP_DATABASE_URL_RO`. The dev setup currently uses `postgres`.
2. Change the dev database `postgres` password (it was exposed during testing).
3. Provide `ERP_SERVICE_TOKEN`.
4. Explain how the ERP grants access to the 290 of 306 users with an empty `page_access`. Today the chatbot gives them no access.
5. Revoking access: tokens last 30 days and `login` has no "disabled" flag. Agree how a departing user is blocked (the chatbot's denylist, or a flag the chatbot can read).

**Data questions**
- Which firm "MAHANADI ORDERS" belongs to (it causes a 77 vs 79 order-count difference).
- Whether period filters should use `created_at` or a business date (bill or dispatch date).
- Purchase indents: 1,410 are counted as pending at Advance Payment and 809 at Arrange Logistics. Confirm whether every indent really needs those steps, or whether some skip them (as found for lifts and dispatches).
- Whether Lead is the empty `lto_*` tables or a new set.

**Approval**
- The client must approve that questions and ERP figures are sent to the chosen LLM provider (OpenAI or Anthropic).
