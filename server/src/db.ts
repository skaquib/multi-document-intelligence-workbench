import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import type { AppConfig } from "./config.js";
import type { DocumentSummary, StoredFact } from "./types.js";

type DocumentRow = {
  id: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  format: string;
  size_bytes: number;
  status: string;
  error: string | null;
  text_content: string | null;
  text_truncated: number;
  char_count: number;
  created_at: string;
  fact_count: number;
};

export type NewDocument = {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  format: string;
  sizeBytes: number;
  status: "ready" | "failed";
  error: string | null;
  textContent: string | null;
  truncated: boolean;
  charCount: number;
  createdAt: string;
};

export type NewFact = {
  id: string;
  documentId: string;
  entityKey: string;
  entityLabel: string;
  kind: string;
  field: string;
  value: string;
  valueKey: string;
  evidence: string;
  createdAt: string;
};

export class Database {
  private readonly db: DatabaseSync;

  constructor(config: Pick<AppConfig, "databasePath">) {
    fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
    this.db = new DatabaseSync(config.databasePath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    const schemaPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../schema.sql");
    const schema = fs.readFileSync(schemaPath, "utf8");
    this.db.exec(schema);
  }

  close(): void {
    this.db.close();
  }

  insertDocument(doc: NewDocument, facts: NewFact[]): void {
    const insertDoc = this.db.prepare(`
      INSERT INTO documents (
        id, original_name, stored_name, mime_type, format, size_bytes, status, error,
        text_content, text_truncated, char_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFact = this.db.prepare(`
      INSERT INTO facts (
        id, document_id, entity_key, entity_label, kind, field, value, value_key, evidence, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.db.exec("BEGIN");
    try {
      insertDoc.run(
        doc.id,
        doc.originalName,
        doc.storedName,
        doc.mimeType,
        doc.format,
        doc.sizeBytes,
        doc.status,
        doc.error,
        doc.textContent,
        doc.truncated ? 1 : 0,
        doc.charCount,
        doc.createdAt,
      );
      for (const fact of facts) {
        insertFact.run(
          fact.id,
          fact.documentId,
          fact.entityKey,
          fact.entityLabel,
          fact.kind,
          fact.field,
          fact.value,
          fact.valueKey,
          fact.evidence,
          fact.createdAt,
        );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listDocuments(): DocumentSummary[] {
    const rows = this.db.prepare(`
      SELECT d.*, (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id) AS fact_count
      FROM documents d
      ORDER BY d.created_at DESC
    `).all() as DocumentRow[];
    return rows.map(toSummary);
  }

  getDocuments(ids: string[]): DocumentSummary[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(", ");
    const rows = this.db.prepare(`
      SELECT d.*, (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id) AS fact_count
      FROM documents d
      WHERE d.id IN (${placeholders})
    `).all(...ids) as DocumentRow[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toSummary(row)] : [];
    });
  }

  getExcerpts(ids: string[], maxChars: number): Map<string, string> {
    const statement = this.db.prepare("SELECT substr(text_content, 1, ?) AS excerpt FROM documents WHERE id = ?");
    return new Map(ids.map((id) => {
      const row = statement.get(maxChars, id) as { excerpt: string | null } | undefined;
      return [id, row?.excerpt ?? ""];
    }));
  }

  getFacts(ids: string[]): StoredFact[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(", ");
    const rows = this.db.prepare(`
      SELECT f.*, d.original_name AS document_name
      FROM facts f
      JOIN documents d ON d.id = f.document_id
      WHERE f.document_id IN (${placeholders})
      ORDER BY d.original_name, f.entity_label, f.field
    `).all(...ids) as Array<{
      id: string;
      document_id: string;
      document_name: string;
      entity_key: string;
      entity_label: string;
      kind: string;
      field: string;
      value: string;
      value_key: string;
      evidence: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      documentId: row.document_id,
      documentName: row.document_name,
      entityKey: row.entity_key,
      entityLabel: row.entity_label,
      kind: row.kind,
      field: row.field,
      value: row.value,
      valueKey: row.value_key,
      evidence: row.evidence,
    }));
  }

  getStoredName(id: string): string | null {
    const row = this.db.prepare("SELECT stored_name FROM documents WHERE id = ?").get(id) as
      | { stored_name: string }
      | undefined;
    return row?.stored_name ?? null;
  }

  deleteDocument(id: string): boolean {
    const result = this.db.prepare("DELETE FROM documents WHERE id = ?").run(id);
    return Number(result.changes) > 0;
  }

  saveAnalysis(id: string, prompt: string, documentIds: string[], provider: string, resultJson: string, createdAt: string): void {
    this.db.prepare(`
      INSERT INTO analyses (id, prompt, document_ids, provider, result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, prompt, JSON.stringify(documentIds), provider, resultJson, createdAt);
  }

  listAnalyses(limit = 8): { id: string; prompt: string; provider: string; createdAt: string }[] {
    const rows = this.db.prepare(`
      SELECT id, prompt, provider, created_at FROM analyses ORDER BY created_at DESC LIMIT ?
    `).all(limit) as { id: string; prompt: string; provider: string; created_at: string }[];
    return rows.map((row) => ({
      id: row.id,
      prompt: row.prompt,
      provider: row.provider,
      createdAt: row.created_at,
    }));
  }

  getAnalysis(id: string): unknown | null {
    const row = this.db.prepare("SELECT result_json FROM analyses WHERE id = ?").get(id) as
      | { result_json: string }
      | undefined;
    return row ? JSON.parse(row.result_json) : null;
  }
}

function toSummary(row: DocumentRow): DocumentSummary {
  const text = row.text_content ?? "";
  return {
    id: row.id,
    originalName: row.original_name,
    format: row.format === "pdf" || row.format === "text" || row.format === "csv" ? row.format : "unknown",
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    status: row.status === "failed" ? "failed" : "ready",
    error: row.error,
    charCount: row.char_count,
    truncated: row.text_truncated === 1,
    factCount: row.fact_count,
    excerpt: text.slice(0, 700),
    createdAt: row.created_at,
  };
}
