import { describe, expect, test } from "bun:test";
import { runAgentTurn, UNGROUNDED_FALLBACK } from "../../../src/llm/agentLoop.js";

// Minimal fake OpenAI client: returns scripted assistant messages, one per call.
function fakeOpenAi(script: string[]) {
  let i = 0;
  const calls: unknown[] = [];
  const client = {
    chat: {
      completions: {
        create: async (req: unknown) => {
          calls.push(req);
          const content = script[Math.min(i++, script.length - 1)];
          return {
            choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          };
        },
      },
    },
  };
  return { client: client as never, calls };
}

const scope = { loginId: "u1", systems: new Set<string>(), allowedFirms: [], pages: [] } as never;
const ctx = { resultSets: new Map(), requestId: "t" } as never;
const opts = { maxRounds: 4, maxCompletionTokens: 100, model: "m" };

describe("runAgentTurn grounding handling", () => {
  test("ungrounded answer is retried once, then replaced with a safe fallback", async () => {
    const { client, calls } = fakeOpenAi(["Pending is 4523 MT", "Still 4523 MT"]);
    const r = await runAgentTurn(client, "sys", [], "how much pending?", scope, ctx, opts);
    expect(r.answerText).toBe(UNGROUNDED_FALLBACK);
    expect(r.groundingOk).toBe(false);
    expect(r.finishReason).toBe("grounding_failed");
    expect(calls.length).toBe(2);
  });

  test("a clean answer passes straight through", async () => {
    const { client, calls } = fakeOpenAi(["Hello! How can I help?"]);
    const r = await runAgentTurn(client, "sys", [], "hi", scope, ctx, opts);
    expect(r.answerText).toBe("Hello! How can I help?");
    expect(r.groundingOk).toBe(true);
    expect(calls.length).toBe(1);
  });

  test("a retry that fixes the answer is accepted", async () => {
    const { client } = fakeOpenAi(["There are 4523 items", "I don't have that figure."]);
    const r = await runAgentTurn(client, "sys", [], "q", scope, ctx, opts);
    expect(r.groundingOk).toBe(true);
    expect(r.answerText).toBe("I don't have that figure.");
  });
});
