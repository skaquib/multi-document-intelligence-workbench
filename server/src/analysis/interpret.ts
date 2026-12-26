import type {
  AnalysisResult,
  Discrepancy,
  DocumentSummary,
  MissingItem,
  PerDocument,
  StoredFact,
} from "../types.js";
import { buildComparison, buildMissing, orderFindings } from "./compare.js";

export type Narrative = {
  summary: string;
  perDocument: { documentId: string; narrative: string }[];
};

export function buildAnalysis(input: {
  id: string;
  createdAt: string;
  prompt: string;
  documents: DocumentSummary[];
  facts: StoredFact[];
  provider: "deterministic" | "llm";
  model: string | null;
  warning: string | null;
  narrative: Narrative | null;
}): AnalysisResult {
  const ready = input.documents.filter((doc) => doc.status === "ready");
  const comparison = buildComparison(input.facts);
  const missing = orderFindings(buildMissing(input.facts, input.prompt), input.prompt);
  const discrepancies = orderFindings(comparison.discrepancies, input.prompt);
  const statusRank = { mismatch: 0, incomplete: 1, equivalent: 2, match: 3 };
  const rows = [...comparison.rows].sort(
    (a, b) => a.entity.localeCompare(b.entity) || statusRank[a.status] - statusRank[b.status] || a.field.localeCompare(b.field),
  );
  const grounded = synthesize(input.prompt, ready, discrepancies, missing, input.facts);

  const narrativeById = new Map(input.narrative?.perDocument.map((item) => [item.documentId, item.narrative]) ?? []);

  const documents: PerDocument[] = input.documents.map((doc) => {
    const factCount = input.facts.filter((fact) => fact.documentId === doc.id).length;
    const modelNarrative = narrativeById.get(doc.id);
    return {
      documentId: doc.id,
      documentName: doc.originalName,
      status: doc.status,
      factCount,
      truncated: doc.truncated,
      error: doc.error,
      narrative: modelNarrative?.trim() || documentDigest(doc, input.facts.filter((fact) => fact.documentId === doc.id)),
      narrativeOrigin: modelNarrative ? "interpreted" : "extracted",
    };
  });

  return {
    id: input.id,
    createdAt: input.createdAt,
    prompt: input.prompt,
    provider: input.provider,
    model: input.model,
    interpretationWarning: input.warning,
    summary: input.narrative?.summary?.trim() || grounded,
    summaryOrigin: "interpreted",
    documents,
    comparison: rows,
    discrepancies,
    missing,
    keyValues: input.facts.map((fact) => ({
      id: fact.id,
      documentId: fact.documentId,
      documentName: fact.documentName,
      entity: fact.entityLabel,
      field: fact.field,
      value: fact.value,
      evidence: fact.evidence,
      kind: fact.kind,
      origin: "extracted" as const,
    })),
    boundariesPreserved: true,
  };
}

export function synthesize(
  prompt: string,
  documents: { originalName: string }[],
  discrepancies: Discrepancy[],
  missing: MissingItem[],
  facts: StoredFact[],
): string {
  const entities = [...new Set(facts.map((fact) => fact.entityLabel))];
  const lines = [
    `Instruction: ${prompt}`,
    `Reviewed ${documents.length} document${documents.length === 1 ? "" : "s"} separately (${documents.map((doc) => doc.originalName).join("; ")}). Each finding stays tied to its source document.`,
  ];
  if (entities.length > 1) {
    lines.push(`Distinct entities were kept apart: ${entities.join("; ")}. A value is only a conflict when the same entity and field disagree.`);
  }
  if (discrepancies.length === 0) {
    lines.push("No conflicting values were found where the same entity and field appear in more than one document.");
  } else {
    lines.push(`Extracted conflicts (${discrepancies.length}):`);
    for (const item of discrepancies.slice(0, 8)) lines.push(`- ${item.summary}`);
  }
  if (missing.length === 0) {
    lines.push("No missing key fields were found across documents that describe the same entity.");
  } else {
    lines.push("Missing or uncorroborated information:");
    for (const item of missing.slice(0, 8)) {
      const present = item.presentIn.length ? `present in ${item.presentIn.join(", ")}` : "not extracted elsewhere";
      const absent = item.absentFrom.length ? `absent from ${item.absentFrom.join(", ")}` : "no absence recorded";
      lines.push(`- ${item.entity} / ${item.field}: ${present}; ${absent}.`);
    }
  }
  lines.push("The comparison table and key-value list are extracted facts. This note only restates them.");
  return lines.join("\n");
}

function documentDigest(doc: DocumentSummary, facts: StoredFact[]): string {
  if (doc.status === "failed") return doc.error ?? "This document could not be read.";
  const fields = [...new Set(facts.map((fact) => fact.field))];
  const entities = [...new Set(facts.map((fact) => fact.entityLabel))];
  const parts = [
    `Extracted ${facts.length} fact${facts.length === 1 ? "" : "s"} from ${doc.originalName}.`,
  ];
  if (entities.length) parts.push(`Entities: ${entities.join("; ")}.`);
  if (fields.length) parts.push(`Fields: ${fields.join(", ")}.`);
  if (doc.truncated) parts.push(`Stored text was capped at ${doc.charCount.toLocaleString()} characters of source; later content was not extracted.`);
  return parts.join(" ");
}
