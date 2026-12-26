# Multi-Document Intelligence Workbench

A full-stack desk for uploading several synthetic documents, giving an analysis instruction, and reading a structured comparison. Each finding stays attached to the document it came from.

## Setup

Requirements: Node.js 22 or newer.

```bash
npm install
npm test
npm run dev
```

Open http://localhost:5173. The API listens on http://localhost:4000.

Copy `.env.example` to `.env` in the repository root if you want to change ports, file limits, or add a model key. With `OPENAI_API_KEY` empty, the app still analyses documents. It extracts facts locally and writes a summary that only restates those facts. With a key set, that summary (and the per-document narrative) is requested from an OpenAI-compatible chat endpoint. The comparison table, discrepancies, gaps, and key values still come from the extractor.

Sample files are in `samples/`. They are invented. Do not replace them with real customer or banking records.

The SQLite file and uploads are created under `server/data/` on first use. The schema is `server/schema.sql` and is applied automatically.

## Architecture

The React client is a workbench: sources on the left, an instruction and the result on the right. It talks only to the Node API.

The API stores three things in SQLite:

- `documents` — file metadata, extraction status, and capped text
- `facts` — values extracted from one document, with the entity, field, evidence snippet, and document id
- `analyses` — the instruction and the structured result

Processing is a pipeline, not one prompt:

1. Validate the extension, size, and basic file signature.
2. Store the bytes under a generated name inside the upload directory.
3. Extract text with a format-specific reader (PDF, plain text, CSV).
4. Extract facts from that document alone.
5. Compare facts across documents only where the entity and field match.
6. Ask for a narrative last, either from the grounded template or from a model that receives each document as its own packet.

Document boundaries stay in the data model. The model is not given one concatenated blob as the source of truth, and it cannot overwrite extracted values.

## Assumptions

- English labels and Latin-script company names are enough for this exercise.
- `Ltd` and `Limited` refer to the same company name. Other spelling differences remain conflicts.
- CSV rows are separate entities when a company-name column is present.
- A field is “missing” when two or more documents describe the same entity and only some of them contain that field, or when a document states that a value was not provided.
- Five megabytes and eight files per batch are enough for the local demo. Text stored for extraction is capped at 100,000 characters.

## Completed functionality

- Upload several documents, including a mix of successes and failures.
- Read PDF, TXT, MD, and CSV.
- Reject empty files, non-PDF bytes with a `.pdf` name, binary text, and unsupported types such as images.
- Accept a free-text instruction, with the brief’s example prompts available as shortcuts.
- Analyse each document on its own, then compare shared entities.
- Show a consolidated summary, a comparison table, discrepancies, a missing-information report, and key-value extraction.
- Show the supporting document and evidence snippet on every extracted value.
- Copy the full output.
- Keep failed documents visible instead of crashing the upload.
- Persist documents, facts, and past runs.
- Run without an API key, and use an OpenAI-compatible model for the narrative when a key is present.

## Known limitations

- There is no OCR. A scanned PDF is stored as failed with an explanation.
- Fact extraction is heuristic. Unusual layouts, multi-column PDFs, and labels outside the alias list can be missed.
- The optional model only writes the narrative. If the call fails, the grounded summary is shown and the failure is named.
- Entity matching is a normalised company name, not a legal-entity register.
- The local SQLite file is single-user. There is no login.

## Security considerations

- Extensions are allow-listed. PDF uploads must start with `%PDF`. Text uploads that contain null bytes are refused.
- Display names drop directory segments. Stored names are generated ids, so a client cannot choose a path.
- Writes are confined to the upload directory and are not served back as static files.
- File size, file count, and instruction length are limited.
- The API does not execute document contents.
- No real customer data is required or included.

Production would add authentication, malware scanning, object storage, a private network for the parser, and a secret manager for the model key. The model would stay behind the same schema: extracted facts remain the record, and generated prose stays labelled as interpretation.

## How this would be productionised

- Move SQLite to PostgreSQL and uploads to object storage with a virus scan before extraction.
- Put parsing and model calls on a queue so a large PDF cannot block the request.
- Keep the per-document fact step. For long files, chunk by page, store page numbers on each fact, and retrieve chunks by document id rather than merging the corpus.
- Validate model JSON against the narrative schema and reject ids the request did not include. That check is already in place for the optional provider.
- Add auth, audit logs, per-user quotas, and retention rules that delete bytes and facts together.

## Tests

`npm test` covers rejection of bad files, CSV quoting, and a full comparison of the synthetic samples. That comparison must catch the licence, address, and revenue conflicts for Northwind, must not treat Harbour Trading’s revenue as the same conflict, and must not flag `Ltd` versus `Limited` as a different company.

## AI development tools

Cursor, using Grok, was used to implement this workbench from the written brief. The structure above — separate extraction, entity-aware comparison, and a narrative that cannot replace extracted facts — is the design the application runs. Edit this paragraph before you submit if you want to record which of those choices you directed yourself.
