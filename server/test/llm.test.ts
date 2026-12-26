import { afterEach, describe, expect, it, vi } from "vitest";
import { interpretWithLlm } from "../src/analysis/llm.js";
import type { DocumentSummary } from "../src/types.js";

const config = { openaiApiKey: "test-key", openaiBaseUrl: "https://model.invalid/v1", openaiModel: "test-model" };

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

  it("refuses a reply without a summary", async () => {
    reply("{}");
    await expect(interpretWithLlm(config, "Compare", [doc("a")], [], new Map())).rejects.toThrow(/summary/);
  });
});
