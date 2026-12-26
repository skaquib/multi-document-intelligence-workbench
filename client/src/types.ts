export type DocumentFormat = "pdf" | "text" | "csv" | "unknown";
export type DocumentStatus = "ready" | "failed";

export type DocumentSummary = {
  id: string;
  originalName: string;
  format: DocumentFormat;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  charCount: number;
  truncated: boolean;
  factCount: number;
  excerpt: string;
  createdAt: string;
};

export type ComparisonCell = {
  documentId: string;
  documentName: string;
  value: string;
  evidence: string;
};

export type ComparisonRow = {
  entity: string;
  field: string;
  status: "match" | "equivalent" | "mismatch" | "incomplete";
  cells: ComparisonCell[];
};

export type Discrepancy = {
  id: string;
  entity: string;
  field: string;
  summary: string;
  origin: "extracted";
  sources: ComparisonCell[];
};

export type MissingItem = {
  id: string;
  entity: string;
  field: string;
  detail: string;
  presentIn: string[];
  absentFrom: string[];
  origin: "extracted" | "stated";
};

export type KeyValue = {
  id: string;
  documentId: string;
  documentName: string;
  entity: string;
  field: string;
  value: string;
  evidence: string;
  kind: string;
  origin: "extracted";
};

export type PerDocument = {
  documentId: string;
  documentName: string;
  status: DocumentStatus;
  narrative: string;
  narrativeOrigin: "extracted" | "interpreted";
  factCount: number;
  truncated: boolean;
  error: string | null;
};

export type AnalysisResult = {
  id: string;
  createdAt: string;
  prompt: string;
  provider: "deterministic" | "llm";
  model: string | null;
  interpretationWarning: string | null;
  summary: string;
  summaryOrigin: "interpreted";
  documents: PerDocument[];
  comparison: ComparisonRow[];
  discrepancies: Discrepancy[];
  missing: MissingItem[];
  keyValues: KeyValue[];
  boundariesPreserved: true;
};

export type HistoryItem = {
  id: string;
  prompt: string;
  provider: string;
  createdAt: string;
};
