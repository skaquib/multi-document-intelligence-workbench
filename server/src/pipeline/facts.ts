import { randomUUID } from "node:crypto";
import type { DocumentFormat } from "../types.js";
import type { ParsedCsv } from "./csv.js";
import { formatMoney, parseMoney } from "./money.js";

export type FactDraft = {
  id: string;
  documentId: string;
  entityKey: string;
  entityLabel: string;
  kind: string;
  field: string;
  value: string;
  valueKey: string;
  evidence: string;
};

const LABEL_ALIASES: Record<string, string> = {
  applicant: "company name",
  company: "company name",
  "company name": "company name",
  "legal name": "company name",
  "name of company": "company name",
  "registered address": "address",
  "trading address": "address",
  address: "address",
  "licence number": "licence number",
  "license number": "licence number",
  "licence no": "licence number",
  "license no": "licence number",
  licence: "licence number",
  license: "licence number",
  "annual revenue": "revenue",
  revenue: "revenue",
  turnover: "revenue",
  "total revenue": "revenue",
  director: "director",
  "director name": "director",
  "incorporation date": "incorporation date",
  "date of incorporation": "incorporation date",
  "financial year": "financial year",
  "expiry date": "expiry date",
  "issue date": "issue date",
  "cash position": "cash position",
  "contact email": "email",
  email: "email",
};

export const MONEY_FIELDS: ReadonlySet<string> = new Set([
  "revenue", "cash position", "profit", "net profit", "total assets", "total liabilities", "loan amount",
]);
const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

const COMPANY_RE = /\b([A-Z][A-Za-z&'-]+(?:\s+[A-Z][A-Za-z&'-]+){0,4}\s+(?:Ltd|Limited|PLC|Co|Company))\b/g;
const ADDRESS_RE = /\b(\d{1,4}\s+[A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){0,4}\s+(?:Road|Street|Avenue|Lane|Quay|Drive))(?:,\s*([A-Z][a-z]+))?/g;
const KV_RE = /^([A-Za-z][A-Za-z0-9 /&().'’-]{1,48}):\s*(.+)$/;
const EMAIL_RE = /\b[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,190}\.[A-Z]{2,24}\b/gi;
const OBLIGATION_RE = /\b(?:must|shall|(?:is|are) (?:required|obliged) to|undertakes? to|agrees? to)\b/i;
const CHUNK_CHARS = 20_000;
const MAX_FACTS = 500;
const ISO_DATE_RE = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
const LONG_DATE_RE = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/gi;
const GAP_RE = /do not have the (licen[cs]e number)/i;

export function extractFacts(input: {
  documentId: string;
  documentName: string;
  format: DocumentFormat;
  text: string;
  csv?: ParsedCsv;
}): FactDraft[] {
  if (input.format === "csv" && input.csv) return factsFromCsv(input.documentId, input.documentName, input.csv);
  return factsFromProse(input.documentId, input.documentName, input.text);
}

export function normalizeLabel(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").replace(/[.:]+$/g, "");
  return LABEL_ALIASES[cleaned] ?? cleaned;
}

export function normalizeEntity(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,]/g, "")
    .replace(/\b(limited|ltd|llc|inc|plc|company|co)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function valueKeyFor(field: string, value: string): string {
  const compact = value.trim().replace(/\s+/g, " ");
  if (MONEY_FIELDS.has(field)) {
    const money = parseMoney(compact);
    if (money) return `money:${money.currency}:${money.amount}`;
  }
  const asDate = normalizeDate(compact);
  if (asDate && /date|year/.test(field)) return `date:${asDate}`;
  if (field === "company name" || field === "director") return `name:${normalizeEntity(compact)}`;
  if (field === "licence number") return `id:${compact.toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
  return compact.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
}

function factsFromProse(documentId: string, documentName: string, text: string): FactDraft[] {
  const facts: FactDraft[] = [];
  const seen = new Set<string>();

  for (const chunk of chunkText(text, CHUNK_CHARS)) {
    collectFromChunk(documentId, chunk, facts, seen);
    if (facts.length > MAX_FACTS) break;
  }
  if (facts.length > MAX_FACTS) {
    facts.length = MAX_FACTS;
    pushFact(facts, seen, {
      documentId,
      kind: "note",
      field: "fact limit",
      value: `Only the first ${MAX_FACTS} facts were kept`,
      evidence: "The document contains more extractable values than the limit",
    });
  }
  return assignEntity(facts, documentId, documentName);
}

/** Splits at paragraph, then line, then sentence breaks so a chunk rarely cuts a statement in half. */
export function chunkText(text: string, size: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      const found = ["\n\n", "\n", ". ", " "]
        .map((separator) => ({ separator, at: window.lastIndexOf(separator) }))
        .find(({ at }) => at > size / 2);
      if (found) end = start + found.at + found.separator.length;
    }
    chunks.push(text.slice(start, end));
    start = end;
  }
  return chunks;
}

function collectFromChunk(documentId: string, text: string, facts: FactDraft[], seen: Set<string>): void {
  const consumed = new Set<string>();

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const match = trimmed.match(KV_RE);
    if (!match) continue;
    const field = normalizeLabel(match[1]);
    const value = match[2].trim();
    if (!field || !value) continue;
    pushFact(facts, seen, {
      documentId,
      kind: kindFor(field, value),
      field,
      value,
      evidence: clip(trimmed),
    });
    consumed.add(value.toLowerCase());
  }

  const prose = text
    .split(/\r?\n/)
    // Labels, page markers, and capitalised headings become blank lines so they never join a sentence.
    .map((line) => (KV_RE.test(line.trim()) || /^--- page \d+ ---$/.test(line.trim()) || /^[A-Z][A-Z &/-]+$/.test(line.trim()) ? "" : line))
    .join("\n");

  for (const match of prose.matchAll(COMPANY_RE)) {
    const value = match[1].trim();
    pushFact(facts, seen, {
      documentId,
      kind: "key_value",
      field: "company name",
      value,
      evidence: clip(windowAround(prose, match.index ?? 0)),
    });
  }

  for (const match of prose.matchAll(ADDRESS_RE)) {
    const street = match[1].trim();
    const city = match[2]?.trim();
    const value = city ? `${street}, ${city}` : street;
    pushFact(facts, seen, {
      documentId,
      kind: "key_value",
      field: "address",
      value,
      evidence: clip(windowAround(prose, match.index ?? 0)),
    });
  }

  const director = prose.match(/\b([A-Z][a-z]+ [A-Z][a-z]+) is a director\b/);
  if (director) {
    pushFact(facts, seen, {
      documentId,
      kind: "key_value",
      field: "director",
      value: director[1],
      evidence: clip(director[0]),
    });
  }

  const gap = prose.match(GAP_RE);
  if (gap) {
    pushFact(facts, seen, {
      documentId,
      kind: "stated_gap",
      field: "licence number",
      value: "not provided (stated in the document)",
      evidence: clip(windowAround(prose, gap.index ?? 0)),
    });
  }

  collectDates(prose, consumed, (value, evidence) => {
    pushFact(facts, seen, { documentId, kind: "date", field: "date", value, evidence });
  });

  for (const match of prose.matchAll(EMAIL_RE)) {
    pushFact(facts, seen, {
      documentId,
      kind: "email",
      field: "email",
      value: match[0],
      evidence: clip(windowAround(prose, match.index ?? 0)),
    });
  }

  for (const sentence of prose.split(/(?<=[.!?;])\s+|\n\s*\n/)) {
    if (!OBLIGATION_RE.test(sentence)) continue;
    pushFact(facts, seen, {
      documentId,
      kind: "obligation",
      field: "obligation",
      value: clip(sentence),
      evidence: sentence,
    });
  }
}

function factsFromCsv(documentId: string, documentName: string, csv: ParsedCsv): FactDraft[] {
  const facts: FactDraft[] = [];
  const maxRows = 200;
  csv.rows.slice(0, maxRows).forEach((row, rowIndex) => {
    const pairs = csv.headers.map((header, index) => ({
      field: normalizeLabel(header),
      value: row[index] ?? "",
      rawLabel: header,
    })).filter((pair) => pair.value);
    const company = pairs.find((pair) => pair.field === "company name");
    const entityKey = company ? normalizeEntity(company.value) : `doc:${documentId}#${rowIndex + 1}`;
    const entityLabel = company?.value || `${documentName} row ${rowIndex + 1}`;
    const seen = new Set<string>();
    for (const pair of pairs) {
      pushFact(facts, seen, {
        documentId,
        entityKey,
        entityLabel,
        kind: kindFor(pair.field, pair.value),
        field: pair.field,
        value: pair.value,
        evidence: `${pair.rawLabel}: ${pair.value}`,
      });
    }
  });
  if (csv.rows.length > maxRows) {
    facts.push({
      id: randomUUID(),
      documentId,
      entityKey: `doc:${documentId}`,
      entityLabel: documentName,
      kind: "note",
      field: "row limit",
      value: `Only the first ${maxRows} rows were ingested`,
      valueKey: `limit:${maxRows}`,
      evidence: `${csv.rows.length} data rows were present`,
    });
  }
  return facts;
}

function assignEntity(facts: FactDraft[], documentId: string, documentName: string): FactDraft[] {
  const company = facts.find((fact) => fact.field === "company name" && fact.kind !== "stated_gap");
  const entityKey = company ? normalizeEntity(company.value) : `doc:${documentId}`;
  const entityLabel = company?.value ?? documentName;
  return facts.map((fact) => ({ ...fact, entityKey, entityLabel }));
}

function pushFact(
  facts: FactDraft[],
  seen: Set<string>,
  input: {
    documentId: string;
    entityKey?: string;
    entityLabel?: string;
    kind: string;
    field: string;
    value: string;
    evidence: string;
  },
): void {
  // The evidence keeps the original wording; only the displayed value is normalised.
  const value = MONEY_FIELDS.has(input.field) ? formatMoney(input.value.trim()) : input.value.trim();
  const key = `${input.entityKey ?? ""}|${input.field}|${value.toLowerCase()}`;
  if (!value || seen.has(key)) return;
  seen.add(key);
  facts.push({
    id: randomUUID(),
    documentId: input.documentId,
    entityKey: input.entityKey ?? "",
    entityLabel: input.entityLabel ?? "",
    kind: input.kind,
    field: input.field,
    value,
    valueKey: input.field === "licence number" && input.kind === "stated_gap"
      ? "stated-gap"
      : valueKeyFor(input.field, value),
    evidence: clip(input.evidence),
  });
}

function collectDates(text: string, consumed: Set<string>, emit: (value: string, evidence: string) => void): void {
  for (const match of text.matchAll(ISO_DATE_RE)) {
    if (consumed.has(match[0].toLowerCase())) continue;
    emit(match[0], clip(windowAround(text, match.index ?? 0)));
  }
  for (const match of text.matchAll(LONG_DATE_RE)) {
    if (consumed.has(match[0].toLowerCase())) continue;
    const iso = `${match[3]}-${MONTHS[match[2].toLowerCase()]}-${match[1].padStart(2, "0")}`;
    emit(iso, clip(windowAround(text, match.index ?? 0)));
  }
}

function normalizeDate(value: string): string | null {
  const iso = value.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const long = value.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/i);
  if (long) return `${long[3]}-${MONTHS[long[2].toLowerCase()]}-${long[1].padStart(2, "0")}`;
  return null;
}

function kindFor(field: string, value: string): string {
  if (MONEY_FIELDS.has(field)) return "money";
  if (/date|year/.test(field) || normalizeDate(value)) return "date";
  if (field === "email" || value.includes("@")) return "email";
  if (field === "licence number") return "identifier";
  return "key_value";
}

function windowAround(text: string, index: number): string {
  const start = Math.max(0, index - 40);
  return text.slice(start, index + 80).replace(/\s+/g, " ");
}

function clip(value: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  return compact.length > 180 ? `${compact.slice(0, 177)}...` : compact;
}
