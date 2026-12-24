/**
 * Prints a login token for an existing ERP `login` row, signed with JWT_SECRET_BACKEND from .env.
 * For LOCAL TESTING ONLY (curl, `bun run eval`, the widget test page). It is the same shape the
 * ERP backend issues: { id } valid for 30 days. Never run this against a production secret.
 *
 *   bun --env-file=.env scripts/make-test-token.ts 1             # testadmin (test database)
 *   bun --env-file=.env scripts/make-test-token.ts 2             # testuser  (Purab only)
 *   bun --env-file=.env scripts/make-test-token.ts 1 --browser   # one line to paste into the
 *                                                                # Chrome console on localhost:5173
 */
import { createRequire } from "node:module";

// Resolved from the service package, wherever bun installed it.
const jwt = createRequire(new URL("../packages/service/package.json", import.meta.url))("jsonwebtoken");

const secret = process.env.JWT_SECRET_BACKEND;
const id = Number(process.argv[2]);
const browser = process.argv.includes("--browser");

if (!secret) {
  console.error("JWT_SECRET_BACKEND is not set (run from the repo root with --env-file=.env).");
  process.exit(2);
}
if (!Number.isInteger(id) || id <= 0) {
  console.error("Usage: bun --env-file=.env scripts/make-test-token.ts <login id> [--browser]");
  process.exit(2);
}

const token = jwt.sign({ id }, secret, { expiresIn: "30d" });

if (!browser) {
  console.log(token);
} else {
  // Matches the fake logins in scripts/test-data/make-seed.ts. The widget only uses this for
  // display; the service always loads the real login row from the database.
  const users: Record<number, object> = {
    1: { id: 1, username: "testadmin", role: "admin", page_access: "all", firm_name: "all", last_login: null },
    2: {
      id: 2,
      username: "testuser",
      role: "user",
      page_access: JSON.stringify({ Indent: { firms: ["Purab"] }, Lift: { firms: ["Purab"] } }),
      firm_name: "Purab",
      last_login: null,
    },
  };
  const user = users[id] ?? { id, username: `user${id}`, role: "user", page_access: null, firm_name: "", last_login: null };
  // Single line on purpose: multi-line pastes are where tokens get broken.
  console.log(
    `localStorage.setItem("passary_token", ${JSON.stringify(token)}); ` +
      `localStorage.setItem("passary_user", ${JSON.stringify(JSON.stringify(user))}); location.reload();`,
  );
}
