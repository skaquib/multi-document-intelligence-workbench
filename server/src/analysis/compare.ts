import { MONEY_FIELDS } from "../pipeline/facts.js";
import type { ComparisonRow, Discrepancy, MissingItem, StoredFact } from "../types.js";

const KEY_FIELDS = [
  "company name",
  "address",
  "licence number",
  "revenue",
  "director",
  "incorporation date",
  "financial year",
  "expiry date",
];

// Listed as key values, but two different obligations or loose dates are not a conflict.
const SKIP_FIELDS = new Set(["date", "obligation", "row limit", "fact limit"]);

type EntitySource = {
  documentId: string;
  documentName: string;
};

export function buildComparison(facts: StoredFact[]): { rows: ComparisonRow[]; discrepancies: Discrepancy[] } {
  const usable = facts.filter((fact) => fact.kind !== "stated_gap" && !SKIP_FIELDS.has(fact.field));
  const groups = new Map<string, StoredFact[]>();
  for (const fact of usable) {
    const key = `${fact.entityKey}\u0000${fact.field}`;
    const list = groups.get(key) ?? [];
    list.push(fact);
    groups.set(key, list);
  }

  const rows: ComparisonRow[] = [];
  for (const group of groups.values()) {
    const valueKeys = new Set(group.map((fact) => fact.valueKey));
    const displays = new Set(group.map((fact) => fact.value.trim().toLowerCase().replace(/\s+/g, " ")));
    const sources = sourcesForEntity(usable, group[0].entityKey);
    const covered = new Set(group.map((fact) => fact.documentId));
    let status: ComparisonRow["status"] = "match";
    if (valueKeys.size > 1) status = "mismatch";
    else if (covered.size < sources.length) status = "incomplete";
    else if (displays.size > 1) status = "equivalent";

    rows.push({
      entity: group[0].entityLabel,
      field: group[0].field,
      status,
      cells: group.map((fact) => ({
        documentId: fact.documentId,
        documentName: fact.documentName,
        value: fact.value,
        evidence: fact.evidence,
      })),
    });
  }

  rows.sort((a, b) => a.entity.localeCompare(b.entity) || a.field.localeCompare(b.field));
  const discrepancies = rows.filter((row) => row.status === "mismatch").map((row, index) => ({
    id: `d${index + 1}`,
    entity: row.entity,
    field: row.field,
    origin: "extracted" as const,
    summary: describeMismatch(row),
    sources: row.cells,
  }));
  return { rows, discrepancies };
}

export function buildMissing(facts: StoredFact[], prompt: string): MissingItem[] {
  const items: MissingItem[] = [];
  const fieldsOfInterest = new Set<string>(KEY_FIELDS);
  for (const field of extraFields(facts, prompt)) fieldsOfInterest.add(field);

  const byEntity = new Map<string, StoredFact[]>();
  for (const fact of facts) {
    if (fact.kind === "note") continue;
    const list = byEntity.get(fact.entityKey) ?? [];
    list.push(fact);
    byEntity.set(fact.entityKey, list);
  }

  let index = 1;
  for (const fact of facts) {
    if (fact.kind !== "stated_gap") continue;
    const holders = facts.filter((other) =>
      other.kind !== "stated_gap" && other.entityKey === fact.entityKey && other.field === fact.field);
    items.push({
      id: `m${index}`,
      entity: fact.entityLabel,
      field: fact.field,
      detail: `${fact.documentName} states that this was not provided.`,
      presentIn: uniqueSources(holders).map((source) => source.documentName),
      absentFrom: [fact.documentName],
      origin: "stated",
    });
    index += 1;
  }

  for (const group of byEntity.values()) {
    const sources = uniqueSources(group);
    if (sources.length < 2) continue;
    const label = group[0].entityLabel;
    for (const field of fieldsOfInterest) {
      if (SKIP_FIELDS.has(field)) continue;
      const holders = group.filter((fact) => fact.field === field && fact.kind !== "stated_gap");
      const presentIds = new Set(holders.map((fact) => fact.documentId));
      if (presentIds.size === 0 || presentIds.size === sources.length) continue;
      items.push({
        id: `m${index}`,
        entity: label,
        field,
        detail: "The field was extracted from some documents for this entity and not from others.",
        presentIn: sources.filter((source) => presentIds.has(source.documentId)).map((source) => source.documentName),
        absentFrom: sources.filter((source) => !presentIds.has(source.documentId)).map((source) => source.documentName),
        origin: "extracted",
      });
      index += 1;
    }
  }

  return items;
}

export function orderFindings<T extends { field: string }>(items: T[], prompt: string): T[] {
  return [...items].sort((a, b) => focusScore(b.field, prompt) - focusScore(a.field, prompt) || a.field.localeCompare(b.field));
}

function sourcesForEntity(facts: StoredFact[], entityKey: string): EntitySource[] {
  return uniqueSources(facts.filter((fact) => fact.entityKey === entityKey));
}

function uniqueSources(facts: StoredFact[]): EntitySource[] {
  const map = new Map<string, EntitySource>();
  for (const fact of facts) {
    if (!map.has(fact.documentId)) {
      map.set(fact.documentId, { documentId: fact.documentId, documentName: fact.documentName });
    }
  }
  return [...map.values()];
}

function describeMismatch(row: ComparisonRow): string {
  const parts = row.cells.map((cell) => `${cell.value} in ${cell.documentName}`);
  return `${row.entity}: ${row.field} differs (${parts.join("; ")}).`;
}

function extraFields(facts: StoredFact[], prompt: string): string[] {
  const fields = [...new Set(facts.map((fact) => fact.field))];
  return fields.filter((field) => promptMentions(prompt, field));
}

export function promptMentions(prompt: string, field: string): boolean {
  const text = prompt.toLowerCase();
  if (text.includes(field)) return true;
  if (field === "licence number" && /licen[cs]e/.test(text)) return true;
  if (MONEY_FIELDS.has(field) && /financ|turnover|money|revenue|rupee|₹/.test(text)) return true;
  if (field.includes("date") && /\bdates?\b|deadline|obligation/.test(text)) return true;
  if (field === "obligation" && /obligation|dut(?:y|ies)|requirement|commitment/.test(text)) return true;
  if (field === "company name" && /\bnames?\b/.test(text)) return true;
  if (field === "address" && /address/.test(text)) return true;
  return false;
}

function focusScore(field: string, prompt: string): number {
  return promptMentions(prompt, field) ? 1 : 0;
}
