# Passary ERP Assistant (master-system chatbot)

Ask the ERP questions in plain English, Hinglish or Hindi and get business answers streamed back. Read-only, firm-scoped, grounded in tool results.

## Packages
- `packages/service` — Hono API: auth, classifier gate, OpenAI tool-calling agent, guards, `/v1/chat` and `/v1/chat/stream` (SSE)
- `packages/widget` — embeddable chat widget (served at `/embed/v1/widget.js`)
- `packages/report-kit` — PDF report rendering

## Setup
1. `bun install`
2. Copy `.env.example` to `.env` and fill it in (read-only ERP role, separate chat DB, Redis, `JWT_SECRET` identical to the backend's, `OPENAI_API_KEY`).
3. Create the database logins: `powershell -ExecutionPolicy Bypass -File scripts\setup-local-db.ps1` (needs `psql`; the SQL files do not run in pgAdmin/Azure Data Studio). Then `bun run db:generate` and `bun run db:migrate:chat`.
4. Report assets: `bash scripts/build-report-fonts.sh` (needs `uv`). The letterhead logo is optional; add it with `LOGO_SRC=/path/to/Passary.jpeg bash scripts/vendor-letterhead-logo.sh`.
5. `bun run dev:service`, `bun run build:widget`

## Local test database (no real ERP data needed)
`powershell -ExecutionPolicy Bypass -File scripts\create-test-db.ps1` creates a throwaway ERP database filled with fake data (logins: id 1 `testadmin` sees everything, id 2 `testuser` sees Purab only), then sets up the chatbot logins and chat tables. It refuses to run if the database already exists. Get a token with `bun scripts/make-test-token.ts 1`.

## Testing
- `bun test` — unit, contract, integration, leak and injection suites
- `bun run typecheck`
- `EVAL_BASE_URL=... EVAL_TOKEN=<jwt> bun run eval` — end-to-end question set in `evals/cases.json` (tool choice, language script, refusals, grounding, latency p50/p95). Fails below `EVAL_MIN_PASS` (default 0.85). Add real business questions to `cases.json` as they come up.

## Answer safety
- Every ID/firm/number in an answer must appear in a tool result from the same turn. On failure the agent retries once with the offending values named; if still ungrounded the user sees a safe fallback and the widget clears the streamed text (SSE `reset` event). The turn is audited with `groundingOk=false`.
- Independent tool calls in one round run in parallel. Rounds are capped by `MAX_TOOL_ROUNDS`.

## More
- [docs/HANDOVER.md](docs/HANDOVER.md) — security controls, settings, testing, monitoring, open items
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Docker, HTTPS, production checklist
- [docs/MODULES.md](docs/MODULES.md) — connected modules and how to add Lead
- [docs/HOST_INTEGRATION.md](docs/HOST_INTEGRATION.md) — adding the widget to the ERP frontend
