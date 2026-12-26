import type { DocumentFormat } from "../types.js";

const ALLOWED: Record<string, DocumentFormat> = {
  ".pdf": "pdf",
  ".txt": "text",
  ".md": "text",
  ".csv": "csv",
};

export type IncomingFile = {
  originalName: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
};

export type ValidFile = {
  ok: true;
  filename: string;
  format: DocumentFormat;
  mimeType: string;
};

export type InvalidFile = {
  ok: false;
  filename: string;
  error: string;
};

export function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "document";
  const cleaned = base.replace(/[^\w.\- ()]+/g, "_").replace(/^\.+/, "").slice(0, 120);
  return cleaned || "document";
}

export function validateFile(file: IncomingFile, maxFileBytes: number): ValidFile | InvalidFile {
  const filename = sanitizeFilename(file.originalName || "document");
  const extension = extensionOf(filename);

  if (!file.originalName || file.size === 0 || file.buffer.length === 0) {
    return { ok: false, filename, error: "The file is empty." };
  }
  if (file.size > maxFileBytes || file.buffer.length > maxFileBytes) {
    return {
      ok: false,
      filename,
      error: `File exceeds the ${Math.round(maxFileBytes / (1024 * 1024))} MB limit.`,
    };
  }

  const format = ALLOWED[extension];
  if (!format) {
    return {
      ok: false,
      filename,
      error: "Unsupported format. Upload a PDF, TXT, MD, or CSV file. Images are not accepted in this build.",
    };
  }

  if (format === "pdf" && !file.buffer.subarray(0, 5).toString("utf8").startsWith("%PDF")) {
    return { ok: false, filename, error: "This file does not look like a valid PDF." };
  }

  if (format !== "pdf" && looksBinary(file.buffer)) {
    return { ok: false, filename, error: "This file does not look like readable text." };
  }

  return {
    ok: true,
    filename,
    format,
    mimeType: file.mimeType || mimeFor(format),
  };
}

function extensionOf(filename: string): string {
  const match = filename.toLowerCase().match(/\.[a-z0-9]+$/);
  return match?.[0] ?? "";
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 1024));
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) suspicious += 1;
  }
  return suspicious > 0;
}

function mimeFor(format: DocumentFormat): string {
  if (format === "pdf") return "application/pdf";
  if (format === "csv") return "text/csv";
  return "text/plain";
}
