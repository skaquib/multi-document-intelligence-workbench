import type { AnalysisResult, DocumentSummary, HistoryItem } from "./types";

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error || `Request failed (${response.status}).`;
  } catch {
    return `Request failed (${response.status}).`;
  }
}

export async function fetchHealth(): Promise<{ llmConfigured: boolean; model: string | null }> {
  const response = await fetch("/api/health");
  if (!response.ok) throw new Error(await readError(response));
  return response.json() as Promise<{ llmConfigured: boolean; model: string | null }>;
}

export async function fetchDocuments(): Promise<DocumentSummary[]> {
  const response = await fetch("/api/documents");
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { documents: DocumentSummary[] };
  return body.documents;
}

export async function uploadDocuments(files: File[]): Promise<{ documents: DocumentSummary[]; rejected: { filename: string; error: string }[] }> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const response = await fetch("/api/documents", { method: "POST", body: form });
  if (!response.ok) throw new Error(await readError(response));
  return response.json() as Promise<{ documents: DocumentSummary[]; rejected: { filename: string; error: string }[] }>;
}

export async function deleteDocument(id: string): Promise<void> {
  const response = await fetch(`/api/documents/${id}`, { method: "DELETE" });
  if (!response.ok && response.status !== 204) throw new Error(await readError(response));
}

export async function runAnalysis(documentIds: string[], prompt: string): Promise<AnalysisResult> {
  const response = await fetch("/api/analyses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentIds, prompt }),
  });
  if (!response.ok) throw new Error(await readError(response));
  return response.json() as Promise<AnalysisResult>;
}

export async function fetchHistory(): Promise<HistoryItem[]> {
  const response = await fetch("/api/analyses");
  if (!response.ok) throw new Error(await readError(response));
  const body = (await response.json()) as { analyses: HistoryItem[] };
  return body.analyses;
}

export async function fetchAnalysis(id: string): Promise<AnalysisResult> {
  const response = await fetch(`/api/analyses/${id}`);
  if (!response.ok) throw new Error(await readError(response));
  return response.json() as Promise<AnalysisResult>;
}
