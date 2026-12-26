import { useMemo, useState } from "react";
import type { AnalysisResult } from "./types";

type Tab = "summary" | "comparison" | "discrepancies" | "missing" | "values" | "documents";

export function Results({ result }: { result: AnalysisResult | null }) {
  const [tab, setTab] = useState<Tab>("summary");
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => (result ? toPlainText(result) : ""), [result]);

  if (!result) {
    return <div className="empty">Results appear here as a summary, a comparison table, discrepancies, gaps, and the extracted values behind them.</div>;
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "summary", label: "Summary" },
    { id: "comparison", label: `Comparison ${result.comparison.length}` },
    { id: "discrepancies", label: `Discrepancies ${result.discrepancies.length}` },
    { id: "missing", label: `Missing ${result.missing.length}` },
    { id: "values", label: `Extracted ${result.keyValues.length}` },
    { id: "documents", label: "Per document" },
  ];

  return (
    <div className="results">
      <div className="results-bar">
        <div className="legend">
          <span className="tag fact">Extracted fact</span>
          <span className="tag interp">Interpretation</span>
          <span className="meta">{result.provider === "llm" ? `Interpretation by ${result.model}` : "Interpretation is a grounded restatement, not a model call"}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(text).then(
              () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
              },
              () => window.alert("The browser blocked clipboard access."),
            );
          }}
        >
          {copied ? "Copied" : "Copy output"}
        </button>
      </div>
      {result.interpretationWarning ? <p className="notice">{result.interpretationWarning}</p> : null}
      <div className="tabs" role="tablist">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "on" : ""} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === "summary" ? (
        <article className="summary">
          <span className="tag interp">Interpretation</span>
          {result.summary.split("\n").map((line, index) => <p key={`${index}-${line}`}>{line}</p>)}
        </article>
      ) : null}

      {tab === "comparison" ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Entity</th>
                <th>Field</th>
                <th>Status</th>
                <th>Values and sources</th>
              </tr>
            </thead>
            <tbody>
              {result.comparison.map((row) => (
                <tr key={`${row.entity}-${row.field}`}>
                  <td>{row.entity}</td>
                  <td>{row.field}</td>
                  <td><span className={`status ${row.status}`}>{row.status}</span></td>
                  <td>
                    {row.cells.map((cell) => (
                      <div key={`${cell.documentId}-${cell.value}`} className="source">
                        <span className="tag fact">{cell.documentName}</span>
                        <strong>{cell.value}</strong>
                        <small>{cell.evidence}</small>
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "discrepancies" ? (
        <div className="cards">
          {result.discrepancies.length === 0 ? <p className="hint">No conflicting values for the same entity and field.</p> : null}
          {result.discrepancies.map((item) => (
            <article key={item.id}>
              <header>
                <span className="tag fact">Extracted</span>
                <h3>{item.entity}</h3>
                <p>{item.field}</p>
              </header>
              <p>{item.summary}</p>
              <div className="split">
                {item.sources.map((source) => (
                  <div key={`${source.documentId}-${source.value}`}>
                    <span className="tag fact">{source.documentName}</span>
                    <strong>{source.value}</strong>
                    <small>{source.evidence}</small>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {tab === "missing" ? (
        <div className="cards">
          {result.missing.length === 0 ? <p className="hint">No gaps across documents that describe the same entity.</p> : null}
          {result.missing.map((item) => (
            <article key={item.id}>
              <header>
                <span className="tag fact">{item.origin === "stated" ? "Stated in source" : "Extracted"}</span>
                <h3>{item.entity}</h3>
                <p>{item.field}</p>
              </header>
              <p>{item.detail}</p>
              <p className="coverage">
                Present in {item.presentIn.join(", ") || "no other document"}. Absent from {item.absentFrom.join(", ") || "none"}.
              </p>
            </article>
          ))}
        </div>
      ) : null}

      {tab === "values" ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Entity</th>
                <th>Field</th>
                <th>Value</th>
                <th>Document</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {result.keyValues.map((item) => (
                <tr key={item.id}>
                  <td>{item.entity}</td>
                  <td>{item.field}</td>
                  <td>{item.value}</td>
                  <td><span className="tag fact">{item.documentName}</span></td>
                  <td>{item.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "documents" ? (
        <div className="cards">
          {result.documents.map((doc) => (
            <article key={doc.documentId}>
              <header>
                <span className={doc.narrativeOrigin === "interpreted" ? "tag interp" : "tag fact"}>
                  {doc.narrativeOrigin === "interpreted" ? "Interpretation" : "Extracted"}
                </span>
                <h3>{doc.documentName}</h3>
                <p>{doc.status === "ready" ? `${doc.factCount} facts` : "Failed"}{doc.truncated ? " · truncated" : ""}</p>
              </header>
              <p>{doc.narrative}</p>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function toPlainText(result: AnalysisResult): string {
  const lines = [
    "MULTI-DOCUMENT ANALYSIS",
    `Instruction: ${result.prompt}`,
    `Provider: ${result.provider}${result.model ? ` (${result.model})` : ""}`,
    "",
    "INTERPRETATION",
    result.summary,
    "",
    "DISCREPANCIES (extracted)",
    ...(result.discrepancies.length ? result.discrepancies.map((item) => `- ${item.summary}`) : ["- None"]),
    "",
    "MISSING INFORMATION (extracted)",
    ...(result.missing.length
      ? result.missing.map((item) => `- ${item.entity} / ${item.field}: present in ${item.presentIn.join(", ") || "none"}; absent from ${item.absentFrom.join(", ") || "none"}`)
      : ["- None"]),
    "",
    "COMPARISON (extracted)",
    ...result.comparison.map((row) => `- ${row.entity} / ${row.field} [${row.status}]: ${row.cells.map((cell) => `${cell.value} (${cell.documentName})`).join(" | ")}`),
    "",
    "KEY VALUES (extracted)",
    ...result.keyValues.map((item) => `- ${item.entity} / ${item.field}: ${item.value} [${item.documentName}]`),
  ];
  return lines.join("\n");
}
