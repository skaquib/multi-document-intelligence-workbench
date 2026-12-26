import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "../config.js";
import type { Database } from "../db.js";
import { buildAnalysis, type Narrative } from "../analysis/interpret.js";
import { interpretWithLlm } from "../analysis/llm.js";

export function analysisRouter(db: Database, config: AppConfig): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ analyses: db.listAnalyses() });
  });

  router.get("/:id", (req, res) => {
    const result = db.getAnalysis(req.params.id);
    if (!result) {
      res.status(404).json({ error: "Analysis not found." });
      return;
    }
    res.json(result);
  });

  router.post("/", (req, res, next) => {
    createAnalysis(req, res).catch(next);
  });

  async function createAnalysis(req: Request, res: Response): Promise<void> {
    const body = (req.body ?? {}) as { prompt?: unknown; documentIds?: unknown };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const rawIds = Array.isArray(body.documentIds) ? body.documentIds : [];
    const documentIds = rawIds.filter((id): id is string => typeof id === "string");

    if (!prompt) {
      res.status(400).json({ error: "Enter an analysis instruction." });
      return;
    }
    if (prompt.length > 2000) {
      res.status(400).json({ error: "The instruction must be 2000 characters or fewer." });
      return;
    }
    if (documentIds.length === 0) {
      res.status(400).json({ error: "Select at least one readable document." });
      return;
    }
    if (documentIds.length > config.maxFiles) {
      res.status(400).json({ error: `Analyse at most ${config.maxFiles} documents at once.` });
      return;
    }

    const uniqueIds = [...new Set(documentIds)];
    const documents = db.getDocuments(uniqueIds);
    if (documents.length !== uniqueIds.length) {
      res.status(400).json({ error: "One or more selected documents no longer exist." });
      return;
    }
    const readable = documents.filter((doc) => doc.status === "ready");
    if (readable.length === 0) {
      res.status(400).json({ error: "None of the selected documents could be read." });
      return;
    }

    const facts = db.getFacts(readable.map((doc) => doc.id));
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    let provider: "deterministic" | "llm" = "deterministic";
    let model: string | null = null;
    let warning: string | null = null;
    let narrative: Narrative | null = null;

    if (config.openaiApiKey) {
      try {
        narrative = await interpretWithLlm(
          config,
          prompt,
          readable,
          facts,
          db.getExcerpts(readable.map((doc) => doc.id), config.maxExcerptChars),
        );
        provider = "llm";
        model = config.openaiModel;
      } catch (error) {
        warning = error instanceof Error ? error.message : "The model could not be reached. Showing the grounded synthesis instead.";
      }
    }

    const result = buildAnalysis({
      id,
      createdAt,
      prompt,
      documents,
      facts,
      provider,
      model,
      warning,
      narrative,
    });
    db.saveAnalysis(id, prompt, readable.map((doc) => doc.id), provider, JSON.stringify(result), createdAt);
    res.status(201).json(result);
  }

  return router;
}
