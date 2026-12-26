import { afterEach, describe, expect, it, vi } from "vitest";
import { interpretWithLlm } from "../src/analysis/llm.js";
import { resolveLlm } from "../src/config.js";
import type { DocumentSummary } from "../src/types.js";

const config = { llmApiKey: "test-key", llmBaseUrl: "https://model.invalid/v1", llmModel: "test-model" };

function doc(id: string): DocumentSummary {
  return {
    id, originalName: `${id}.txt`, format: "text", mimeType: "text/plain", sizeBytes: 10, status: "ready", error: null,
    charCount: 10, truncated: false, factCount: 0, excerpt: "", createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function reply(content: string): ReturnType<typeof vi.fn<typeof fetch>> {
  const mock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] })));
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

describe("model narrative", () => {
  it("sends one packet per document and drops ids the request did not include", async () => {
    const mock = reply(JSON.stringify({
      summary: "ok",
      perDocument: [{ documentId: "a", narrative: "A" }, { documentId: "invented", narrative: "X" }],
    }));
    const excerpts = new Map([["a", "alpha text"], ["b", "beta text"]]);
    const result = await interpretWithLlm(config, "Compare", [doc("a"), doc("b")], [], excerpts);
    expect(result.perDocument).toEqual([{ documentId: "a", narrative: "A" }]);
    const body = JSON.parse(String(mock.mock.calls[0][1]?.body)) as { messages: { content: string }[] };
    expect(body.messages[1].content).toMatch(/DOCUMENT id=a [\s\S]*alpha text[\s\S]*DOCUMENT id=b [\s\S]*beta text/);
  });

  it("accepts JSON wrapped in a code fence", async () => {
    reply('```json\n{"summary":"fenced"}\n```');
    expect((await interpretWithLlm(config, "Compare", [doc("a")], [], new Map())).summary).toBe("fenced");
  });

  it.each([[401, "denied"], [400, "Please pass a valid API key"]])("explains a rejected key (%i) without echoing the response", async (status, body) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(body, { status })));
    await expect(interpretWithLlm(config, "Compare", [doc("a")], [], new Map())).rejects.toThrow(
      `The model provider rejected the API key (${status}). Showing the grounded synthesis instead.`,
    );
  });

  it("refuses a reply without a summary", async () => {
    reply("{}");
    await expect(interpretWithLlm(config, "Compare", [doc("a")], [], new Map())).rejects.toThrow(/summary/);
  });
});

describe("provider selection", () => {
  it("prefers Gemini, then OpenAI, then no model", () => {
    const gemini = resolveLlm({ GEMINI_API_KEY: " g ", OPENAI_API_KEY: "o" });
    expect(gemini.llmApiKey).toBe("g");
    expect(gemini.llmBaseUrl).toContain("generativelanguage.googleapis.com");
    expect(resolveLlm({ GEMINI_API_KEY: "", OPENAI_API_KEY: "o" })).toMatchObject({ llmApiKey: "o", llmModel: "gpt-4o-mini" });
    expect(resolveLlm({}).llmApiKey).toBe("");
  });
});
