import { useEffect, useMemo, useState } from "react";
import { deleteDocument, fetchAnalysis, fetchDocuments, fetchHealth, fetchHistory, runAnalysis, uploadDocuments } from "./api";
import { Results } from "./Results";
import type { AnalysisResult, DocumentSummary, HistoryItem } from "./types";

const EXAMPLES = [
  "Compare the information across all uploaded documents.",
  "Identify inconsistencies between the application form and supporting documents.",
  "Extract key dates, obligations, financial values, and missing information.",
  "Compare the financial position of the companies represented in the documents.",
  "Highlight discrepancies in names, addresses, licence details, or revenue figures.",
];

export function App() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [prompt, setPrompt] = useState(EXAMPLES[0]);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [busy, setBusy] = useState<"upload" | "analyse" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [llm, setLlm] = useState<string>("Grounded synthesis");
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    void Promise.all([fetchDocuments(), fetchHistory(), fetchHealth()])
      .then(([docs, past, health]) => {
        setDocuments(docs);
        setSelected(docs.filter((doc) => doc.status === "ready").map((doc) => doc.id));
        setHistory(past);
        setLlm(health.llmConfigured && health.model ? `Model ${health.model}` : "Grounded synthesis");
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not reach the API."));
  }, []);

  const readyCount = useMemo(() => documents.filter((doc) => doc.status === "ready" && selected.includes(doc.id)).length, [documents, selected]);

  async function onFiles(files: File[]) {
    if (files.length === 0) return;
    setBusy("upload");
    setError(null);
    setNotice(null);
    try {
      const outcome = await uploadDocuments(files);
      const docs = await fetchDocuments();
      setDocuments(docs);
      setSelected((current) => {
        const added = outcome.documents.filter((doc) => doc.status === "ready").map((doc) => doc.id);
        return [...new Set([...current, ...added])];
      });
      if (outcome.rejected.length) {
        setNotice(outcome.rejected.map((item) => `${item.filename}: ${item.error}`).join(" "));
      }
      const failed = outcome.documents.filter((doc) => doc.status === "failed");
      if (failed.length) {
        setNotice((current) => [current, ...failed.map((doc) => `${doc.originalName}: ${doc.error}`)].filter(Boolean).join(" "));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setBusy(null);
    }
  }

  async function onAnalyse() {
    setBusy("analyse");
    setError(null);
    try {
      const next = await runAnalysis(selected, prompt);
      setResult(next);
      setHistory(await fetchHistory());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Analysis failed.");
    } finally {
      setBusy(null);
    }
  }

  async function onDelete(id: string) {
    setError(null);
    try {
      await deleteDocument(id);
      setDocuments((current) => current.filter((doc) => doc.id !== id));
      setSelected((current) => current.filter((item) => item !== id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove that document.");
    }
  }

  return (
    <div className="page">
      <header className="mast">
        <div>
          <p className="eyebrow">Document desk</p>
          <h1>Multi-Document Intelligence Workbench</h1>
          <p className="lede">
            Upload separate sources, ask for a comparison, and read findings that still name the document they came from.
          </p>
        </div>
        <div className="provider">{llm}</div>
      </header>

      <main className="layout">
        <section className="panel">
          <div className="panel-head">
            <h2>Sources</h2>
            <span>{documents.length} file{documents.length === 1 ? "" : "s"}</span>
          </div>
          <label
            className={dragging ? "drop active" : "drop"}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              void onFiles([...event.dataTransfer.files]);
            }}
          >
            <input
              type="file"
              multiple
              accept=".pdf,.txt,.md,.csv,application/pdf,text/plain,text/csv"
              onChange={(event) => {
                void onFiles([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
            <strong>{busy === "upload" ? "Reading documents…" : "Drop PDF, TXT, or CSV files"}</strong>
            <span>Several documents at once. Images and other formats are refused with a reason.</span>
          </label>

          <ul className="docs">
            {documents.map((doc) => (
              <li key={doc.id} className={doc.status === "failed" ? "doc failed" : "doc"}>
                <label>
                  <input
                    type="checkbox"
                    disabled={doc.status !== "ready"}
                    checked={selected.includes(doc.id)}
                    onChange={(event) => {
                      setSelected((current) => event.target.checked ? [...current, doc.id] : current.filter((id) => id !== doc.id));
                    }}
                  />
                  <span>
                    <strong>{doc.originalName}</strong>
                    <small>
                      {doc.format.toUpperCase()} · {formatBytes(doc.sizeBytes)} · {doc.status === "ready" ? `${doc.factCount} extracted facts` : "unreadable"}
                      {doc.truncated ? " · partly analysed" : ""}
                    </small>
                    {doc.error ? <em>{doc.error}</em> : null}
                  </span>
                </label>
                <button type="button" onClick={() => void onDelete(doc.id)} aria-label={`Remove ${doc.originalName}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          {documents.length === 0 ? <p className="hint">No documents yet. The sample set lives in the <code>samples</code> folder.</p> : null}
        </section>

        <section className="panel work">
          <div className="panel-head">
            <h2>Instruction</h2>
            <span>{readyCount} selected</span>
          </div>
          <div className="examples">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className={prompt === example ? "chip on" : "chip"} onClick={() => setPrompt(example)}>
                {example}
              </button>
            ))}
          </div>
          <textarea value={prompt} maxLength={2000} onChange={(event) => setPrompt(event.target.value)} />
          <div className="actions">
            <button type="button" className="primary" disabled={busy !== null || readyCount === 0 || !prompt.trim()} onClick={() => void onAnalyse()}>
              {busy === "analyse" ? "Analysing…" : "Analyse documents"}
            </button>
            <p>Facts are extracted per document before anything is compared. Different companies are not treated as one record.</p>
          </div>
          {notice ? <p className="notice">{notice}</p> : null}
          {error ? <p className="error" role="alert">{error}</p> : null}
          <Results result={result} />
          {history.length > 0 ? (
            <div className="history">
              <h3>Earlier runs</h3>
              <ul>
                {history.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => void fetchAnalysisSafe(item.id, setResult, setError)}>
                      {item.prompt}
                    </button>
                    <small>{item.provider} · {new Date(item.createdAt).toLocaleString()}</small>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}

async function fetchAnalysisSafe(
  id: string,
  setResult: (result: AnalysisResult) => void,
  setError: (message: string | null) => void,
) {
  try {
    setResult(await fetchAnalysis(id));
    setError(null);
  } catch (reason) {
    setError(reason instanceof Error ? reason.message : "Could not load that run.");
  }
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
