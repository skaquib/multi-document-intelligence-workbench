import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildAnalysis } from "../src/analysis/interpret.js";
import { parseCsv } from "../src/pipeline/csv.js";
import { extractContent } from "../src/pipeline/extract.js";
import { chunkText, extractFacts } from "../src/pipeline/facts.js";
import { validateFile } from "../src/pipeline/validate.js";
import type { DocumentSummary, StoredFact } from "../src/types.js";

const samples = path.resolve(process.cwd(), "../samples");

describe("file validation", () => {
  it("rejects unsupported, empty, and invalid documents", () => {
    expect(validateFile(file("scan.png", Buffer.from("not-an-image")), 1000).ok).toBe(false);
    expect(validateFile(file("empty.txt", Buffer.alloc(0)), 1000).ok).toBe(false);
    const fakePdf = validateFile(file("notes.pdf", Buffer.from("hello")), 1000);
    expect(fakePdf.ok).toBe(false);
    if (!fakePdf.ok) expect(fakePdf.error).toMatch(/valid PDF/i);
    const huge = validateFile(file("notes.txt", Buffer.from("hello world")), 4);
    expect(huge.ok).toBe(false);
  });

  it("accepts text and strips path segments from the stored display name", () => {
    const result = validateFile(file("..\\secret\\application-form.txt", Buffer.from("Applicant: Example Co")), 1000);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.filename).toBe("application-form.txt");
  });
});

describe("pdf extraction", () => {
  it("reads text from the synthetic licence certificate", async () => {
    const buffer = readFileSync(path.join(samples, "licence-certificate.pdf"));
    const extracted = await extractContent("pdf", buffer, 20_000);
    expect(extracted.text).toContain("NL-20418");
    expect(extracted.text).toContain("Northwind Logistics Limited");
    const facts = extractFacts({ documentId: "pdf", documentName: "licence.pdf", format: "pdf", text: extracted.text });
    expect(facts.find((fact) => fact.kind === "obligation")?.value).toMatch(/^The licence holder must notify/);
  });
});

describe("csv parsing", () => {
  it("keeps quoted commas inside a cell", () => {
    const parsed = parseCsv('company_name,registered_address\nNorthwind,"14 Harbour Road, London"\n');
    expect(parsed.headers).toEqual(["company_name", "registered_address"]);
    expect(parsed.rows[0][1]).toBe("14 Harbour Road, London");
  });
});

describe("cross-document analysis", () => {
  const documents = [
    ready("app", "application-form.txt"),
    ready("lic", "licence-certificate.txt"),
    ready("fin", "financial-summary.csv"),
    ready("let", "director-letter.txt"),
  ];
  const facts = [
    ...factsFrom("app", "application-form.txt", "text", readFileSync(path.join(samples, "application-form.txt"), "utf8")),
    ...factsFrom("lic", "licence-certificate.txt", "text", readFileSync(path.join(samples, "licence-certificate.txt"), "utf8")),
    ...factsFrom("fin", "financial-summary.csv", "csv", readFileSync(path.join(samples, "financial-summary.csv"), "utf8")),
    ...factsFrom("let", "director-letter.txt", "text", readFileSync(path.join(samples, "director-letter.txt"), "utf8")),
  ];

  it("keeps company boundaries and cites the source of each conflict", () => {
    const result = buildAnalysis({
      id: "analysis-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      prompt: "Highlight discrepancies in names, addresses, licence details, or revenue figures.",
      documents,
      facts,
      provider: "deterministic",
      model: null,
      warning: null,
      narrative: null,
    });

    const fields = result.discrepancies.map((item) => `${item.entity} / ${item.field}`);
    expect(fields).toContain("Northwind Logistics Ltd / licence number");
    expect(fields).toContain("Northwind Logistics Ltd / revenue");
    expect(fields).toContain("Northwind Logistics Ltd / address");
    expect(fields.some((field) => field.startsWith("Harbour Trading"))).toBe(false);

    const revenue = result.discrepancies.find((item) => item.field === "revenue");
    expect(revenue?.sources.map((source) => source.documentName).sort()).toEqual([
      "application-form.txt",
      "financial-summary.csv",
    ]);
    expect(revenue?.origin).toBe("extracted");
    expect(revenue?.sources.map((source) => source.value).sort()).toEqual(["₹21,00,000", "₹24,00,000"]);
    expect(revenue?.sources.find((source) => source.documentName.endsWith(".csv"))?.evidence).toBe("annual_revenue: 2100000");
    expect(result.summary).toContain("application-form.txt");
    expect(result.summary).toContain("financial-summary.csv");
    expect(result.keyValues.every((item) => item.origin === "extracted")).toBe(true);
    expect(result.boundariesPreserved).toBe(true);
  });

  it("records a stated gap and does not treat Ltd and Limited as a name conflict", () => {
    const result = buildAnalysis({
      id: "analysis-2",
      createdAt: "2026-01-01T00:00:00.000Z",
      prompt: "Identify missing information.",
      documents,
      facts,
      provider: "deterministic",
      model: null,
      warning: null,
      narrative: null,
    });
    expect(result.discrepancies.some((item) => item.field === "company name")).toBe(false);
    const stated = result.missing.find((item) => item.origin === "stated" && item.field === "licence number");
    expect(stated?.absentFrom).toEqual(["director-letter.txt"]);
    expect([...(stated?.presentIn ?? [])].sort()).toEqual(["application-form.txt", "licence-certificate.txt"]);
    const company = result.comparison.find((row) => row.field === "company name" && row.entity.startsWith("Northwind"));
    expect(company?.status).toBe("equivalent");
    expect(result.summary).toContain("Distinct entities were kept apart: Northwind Logistics Ltd; Harbour Trading Co.");
  });
});

describe("obligations and instruction focus", () => {
  const facts = factsFrom("lic", "licence.txt", "text", readFileSync(path.join(samples, "licence-certificate.txt"), "utf8"));
  const summaryFor = (prompt: string): string => buildAnalysis({
    id: "a", createdAt: "2026-01-01T00:00:00.000Z", prompt, documents: [ready("lic", "licence.txt")], facts,
    provider: "deterministic", model: null, warning: null, narrative: null,
  }).summary;

  it("extracts obligations with their source and surfaces them only when asked", () => {
    const obligations = facts.filter((fact) => fact.kind === "obligation");
    expect(obligations).toHaveLength(1);
    expect(obligations[0].value).toMatch(/^The licence holder must notify .* within 14 days\.$/);
    expect(summaryFor("Extract obligations")).toContain(`${obligations[0].value} [licence.txt]`);
    expect(summaryFor("Check the address")).not.toContain("must notify");
  });
});

describe("large documents", () => {
  it("splits text without losing or duplicating anything", () => {
    const text = "One sentence here. Another line\nand more.\n\n".repeat(500);
    const chunks = chunkText(text, 1000);
    expect(chunks.length).toBeGreaterThan(10);
    expect(chunks.every((chunk) => chunk.length <= 1000)).toBe(true);
    expect(chunks.join("")).toBe(text);
  });

  it("finds facts far beyond the stored-text cap and keeps the entity", () => {
    const filler = "Nothing of note is recorded on this line.\n".repeat(6000);
    const facts = factsFrom("big", "big.txt", "text", `Company: Example Ltd\n${filler}Licence number: ZZ-99\n`);
    const licence = facts.find((fact) => fact.field === "licence number");
    expect(licence?.value).toBe("ZZ-99");
    expect(licence?.entityLabel).toBe("Example Ltd");
  });

  it("caps the number of facts and says so", () => {
    const text = Array.from({ length: 700 }, (_, index) => `Item ${index}: value ${index}`).join("\n");
    const facts = factsFrom("many", "many.txt", "text", text);
    expect(facts).toHaveLength(501);
    expect(facts.at(-1)?.kind).toBe("note");
  });
});

function file(originalName: string, buffer: Buffer) {
  return { originalName, mimeType: "application/octet-stream", size: buffer.length, buffer };
}

function ready(id: string, name: string): DocumentSummary {
  return {
    id,
    originalName: name,
    format: name.endsWith(".csv") ? "csv" : "text",
    mimeType: "text/plain",
    sizeBytes: 10,
    status: "ready",
    error: null,
    charCount: 10,
    truncated: false,
    factCount: 0,
    excerpt: "",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function factsFrom(id: string, name: string, format: "text" | "csv", text: string): StoredFact[] {
  const csv = format === "csv" ? parseCsv(text) : undefined;
  return extractFacts({ documentId: id, documentName: name, format, text, csv }).map((fact) => ({
    ...fact,
    documentName: name,
  }));
}
