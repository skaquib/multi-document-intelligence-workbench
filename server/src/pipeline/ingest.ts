import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "../config.js";
import type { NewDocument, NewFact } from "../db.js";
import { extractContent } from "./extract.js";
import { extractFacts } from "./facts.js";
import { validateFile, type IncomingFile } from "./validate.js";

export type IngestOutcome =
  | { ok: true; document: NewDocument; facts: NewFact[] }
  | { ok: false; filename: string; error: string };

export async function ingestFile(config: AppConfig, file: IncomingFile): Promise<IngestOutcome> {
  const validation = validateFile(file, config.maxFileBytes);
  if (!validation.ok) return { ok: false, filename: validation.filename, error: validation.error };

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  let storedName = "";
  try {
    storedName = writeUpload(config.uploadDir, id, validation.filename, file.buffer);
    const extracted = await extractContent(validation.format, file.buffer, config.maxAnalysedChars);
    const drafts = extractFacts({
      documentId: id,
      documentName: validation.filename,
      format: validation.format,
      text: extracted.text,
      csv: extracted.csv,
    });
    return {
      ok: true,
      document: {
        id,
        originalName: validation.filename,
        storedName,
        mimeType: validation.mimeType,
        format: validation.format,
        sizeBytes: file.size,
        status: "ready",
        error: null,
        // Facts come from everything analysed; only the stored copy is shortened.
        textContent: extracted.text.slice(0, config.maxStoredChars),
        truncated: extracted.truncated || drafts.some((draft) => draft.kind === "note"),
        charCount: extracted.charCount,
        createdAt,
      },
      facts: drafts.map((draft) => ({ ...draft, createdAt })),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The document could not be processed.";
    if (!storedName) {
      return { ok: false, filename: validation.filename, error: message };
    }
    return {
      ok: true,
      document: {
        id,
        originalName: validation.filename,
        storedName,
        mimeType: validation.mimeType,
        format: validation.format,
        sizeBytes: file.size,
        status: "failed",
        error: message,
        textContent: null,
        truncated: false,
        charCount: 0,
        createdAt,
      },
      facts: [],
    };
  }
}

export function writeUpload(uploadDir: string, id: string, filename: string, buffer: Buffer): string {
  const root = path.resolve(uploadDir);
  fs.mkdirSync(root, { recursive: true });
  const extension = path.extname(filename).toLowerCase().replace(/[^.\w]/g, "") || ".bin";
  const storedName = `${id}${extension}`;
  const full = path.resolve(root, storedName);
  const relative = path.relative(root, full);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Refusing to store a file outside the upload directory.");
  }
  fs.writeFileSync(full, buffer, { flag: "wx" });
  return storedName;
}

export function removeUpload(uploadDir: string, storedName: string): void {
  const root = path.resolve(uploadDir);
  const full = path.resolve(root, storedName);
  const relative = path.relative(root, full);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return;
  if (fs.existsSync(full)) fs.unlinkSync(full);
}
