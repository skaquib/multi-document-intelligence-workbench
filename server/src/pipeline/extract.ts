import type { DocumentFormat } from "../types.js";
import { parseCsv, type ParsedCsv } from "./csv.js";

export type Extraction = {
  text: string;
  csv?: ParsedCsv;
  truncated: boolean;
  charCount: number;
};

const PAGE_BREAK = "\n\n";

export async function extractContent(
  format: DocumentFormat,
  buffer: Buffer,
  maxStoredChars: number,
): Promise<Extraction> {
  if (format === "pdf") return extractPdf(buffer, maxStoredChars);
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  if (format === "csv") {
    const csv = parseCsv(text);
    if (csv.headers.length === 0) {
      throw new Error("The CSV file has no header row.");
    }
    return cap(text, maxStoredChars, csv);
  }
  if (!text.trim()) throw new Error("The text file has no readable content.");
  return cap(text, maxStoredChars);
}

async function extractPdf(buffer: Buffer, maxStoredChars: number): Promise<Extraction> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(result.text) ? result.text : [result.text];
    const text = pages
      .map((page, index) => `--- page ${index + 1} ---\n${page ?? ""}`)
      .join(PAGE_BREAK)
      .trim();
    if (!text.replace(/--- page \d+ ---/g, "").trim()) {
      throw new Error("No text could be extracted. Scanned or image-only PDFs need OCR, which is not enabled.");
    }
    return cap(text, maxStoredChars);
  } catch (error) {
    if (error instanceof Error && /No text could be extracted|OCR/.test(error.message)) throw error;
    throw new Error("This PDF could not be read. It may be corrupt, encrypted, or image-only.");
  }
}

function cap(text: string, maxStoredChars: number, csv?: ParsedCsv): Extraction {
  const charCount = text.length;
  const truncated = charCount > maxStoredChars;
  return {
    text: truncated ? text.slice(0, maxStoredChars) : text,
    csv,
    truncated,
    charCount,
  };
}
