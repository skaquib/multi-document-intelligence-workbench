import type { AppConfig } from "../config.js";
import type { DocumentSummary, StoredFact } from "../types.js";
import type { Narrative } from "./interpret.js";

export async function interpretWithLlm(
  config: Pick<AppConfig, "openaiApiKey" | "openaiBaseUrl" | "openaiModel" | "maxExcerptChars">,
  prompt: string,
  documents: DocumentSummary[],
  facts: StoredFact[],
): Promise<Narrative> {
  const packets = documents.map((doc) => {
    const docFacts = facts.filter((fact) => fact.documentId === doc.id);
    const factLines = docFacts.slice(0, 40).map((fact) => `- [${fact.kind}] ${fact.entityLabel} / ${fact.field}: ${fact.value} | ${fact.evidence}`);
    const excerpt = (doc.excerpt || "").slice(0, config.maxExcerptChars);
    return [
      `DOCUMENT id=${doc.id} name=${doc.originalName} format=${doc.format} status=${doc.status}`,
      docFacts.length ? "EXTRACTED FACTS:" : "EXTRACTED FACTS: none",
      ...factLines,
      "EXCERPT:",
      excerpt || "(empty)",
    ].join("\n");
  });

  const response = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: {
      Authorization: `Bearer ${config.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.openaiModel,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "You analyse documents that must stay separate.",
            "Do not invent figures, names, dates, or addresses.",
            "Every sentence must be supportable by the extracted facts.",
            "Do not merge documents into one undifferentiated source.",
            "Return JSON: {\"summary\": string, \"perDocument\": [{\"documentId\": string, \"narrative\": string}]}",
            "Use only the provided document ids. The summary is interpretation; do not claim a value that is not in the facts.",
          ].join(" "),
        },
        {
          role: "user",
          content: `USER INSTRUCTION:\n${prompt}\n\n${packets.join("\n\n")}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`The model request failed (${response.status}).`);
  }
  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("The model returned an empty response.");
  return parseNarrative(content, documents.map((doc) => doc.id));
}

function parseNarrative(content: string, allowedIds: string[]): Narrative {
  const parsed = JSON.parse(content) as { summary?: unknown; perDocument?: unknown };
  if (typeof parsed.summary !== "string" || !parsed.summary.trim()) {
    throw new Error("The model response did not include a summary.");
  }
  const allowed = new Set(allowedIds);
  const perDocument = Array.isArray(parsed.perDocument)
    ? parsed.perDocument.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const record = item as { documentId?: unknown; narrative?: unknown };
        if (typeof record.documentId !== "string" || typeof record.narrative !== "string") return [];
        if (!allowed.has(record.documentId)) return [];
        return [{ documentId: record.documentId, narrative: record.narrative }];
      })
    : [];
  return { summary: parsed.summary.trim(), perDocument };
}
