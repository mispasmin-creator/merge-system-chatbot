import { describe, expect, test, afterEach } from "bun:test";
import { createAnthropicClient, toAnthropicMessages } from "../../../src/llm/anthropic.js";
import { resolveLlmConfig } from "../../../src/llm/openai.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("toAnthropicMessages", () => {
  test("hoists system, maps tool calls/results, merges same-role turns", () => {
    const { system, messages } = toAnthropicMessages([
      { role: "system", content: "SYS" },
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          { id: "t1", type: "function", function: { name: "a", arguments: '{"x":1}' } },
          { id: "t2", type: "function", function: { name: "b", arguments: "" } },
        ],
      },
      { role: "tool", tool_call_id: "t1", content: "r1" },
      { role: "tool", tool_call_id: "t2", content: "r2" },
      { role: "user", content: "retry" },
    ]);
    expect(system).toBe("SYS");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages[1]!.content).toEqual([
      { type: "tool_use", id: "t1", name: "a", input: { x: 1 } },
      { type: "tool_use", id: "t2", name: "b", input: {} },
    ]);
    expect(messages[2]!.content.map((b) => b.type)).toEqual(["tool_result", "tool_result", "text"]);
  });
});

describe("createAnthropicClient", () => {
  test("non-streaming: maps text, tool_use, usage and stop reason", async () => {
    let sent: any;
    globalThis.fetch = (async (_u: unknown, init: any) => {
      sent = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          content: [
            { type: "text", text: "ok" },
            { type: "tool_use", id: "tu1", name: "top_n", input: { n: 3 } },
          ],
          stop_reason: "tool_use",
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
        { status: 200 }
      );
    }) as never;
    const c = createAnthropicClient("k");
    const r = await c.chat.completions.create({
      model: "m",
      messages: [{ role: "user", content: "q" }],
      tools: [{ type: "function", function: { name: "top_n", description: "d", parameters: { type: "object" } } }],
      max_completion_tokens: 50,
    });
    expect(sent.max_tokens).toBe(50);
    expect(sent.tools[0].name).toBe("top_n");
    expect(r.choices[0].finish_reason).toBe("tool_calls");
    expect(r.choices[0].message.tool_calls[0].function.arguments).toBe('{"n":3}');
    expect(r.usage).toMatchObject({ prompt_tokens: 10, completion_tokens: 5 });
  });

  test("streaming: yields text deltas, tool-call deltas and final usage", async () => {
    const sse = [
      { type: "message_start", message: { usage: { input_tokens: 7, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hel" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "lo" } },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "tu", name: "f" } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"a"' } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: ":1}" } },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 9 } },
      { type: "message_stop" },
    ]
      .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
      .join("");
    globalThis.fetch = (async () => new Response(sse, { status: 200 })) as never;
    const c = createAnthropicClient("k");
    const stream = await c.chat.completions.create({ model: "m", messages: [{ role: "user", content: "q" }], stream: true });
    let text = "";
    let args = "";
    let finish = "";
    let usage: any;
    for await (const ch of stream) {
      const d = ch.choices[0]?.delta;
      if (d?.content) text += d.content;
      for (const tc of d?.tool_calls ?? []) args += tc.function?.arguments ?? "";
      if (ch.choices[0]?.finish_reason) finish = ch.choices[0].finish_reason;
      if (ch.usage) usage = ch.usage;
    }
    expect(text).toBe("Hello");
    expect(args).toBe('{"a":1}');
    expect(finish).toBe("tool_calls");
    expect(usage).toMatchObject({ prompt_tokens: 7, completion_tokens: 9 });
  });

  test("parse: forces the schema tool and returns its input as `parsed`", async () => {
    let sent: any;
    globalThis.fetch = (async (_u: unknown, init: any) => {
      sent = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          content: [{ type: "tool_use", id: "x", name: "classifier_output", input: { verdict: "greeting", reason: "hi" } }],
          stop_reason: "tool_use",
          usage: {},
        }),
        { status: 200 }
      );
    }) as never;
    const c = createAnthropicClient("k");
    const r = await c.beta.chat.completions.parse({
      model: "m",
      messages: [{ role: "user", content: "hi" }],
      response_format: { type: "json_schema", json_schema: { name: "classifier_output", schema: { type: "object" } } },
    });
    expect(sent.tool_choice).toEqual({ type: "tool", name: "classifier_output" });
    expect(r.choices[0].message.parsed).toEqual({ verdict: "greeting", reason: "hi" });
  });
});

describe("resolveLlmConfig", () => {
  test("auto-picks by which key is set; explicit LLM_PROVIDER wins", () => {
    expect(resolveLlmConfig({ OPENAI_API_KEY: "o" }).provider).toBe("openai");
    expect(resolveLlmConfig({ ANTHROPIC_API_KEY: "a" })).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5" });
    expect(resolveLlmConfig({ OPENAI_API_KEY: "o", ANTHROPIC_API_KEY: "a", LLM_PROVIDER: "anthropic" }).provider).toBe("anthropic");
    expect(() => resolveLlmConfig({ LLM_PROVIDER: "anthropic", OPENAI_API_KEY: "o" })).toThrow();
  });
});
