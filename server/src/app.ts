import express from "express";
import type { AppConfig } from "./config.js";
import { Database } from "./db.js";
import { analysisRouter } from "./routes/analyses.js";
import { documentRouter } from "./routes/documents.js";

export type AppContext = {
  app: express.Express;
  db: Database;
};

export function createApp(config: AppConfig): AppContext {
  const db = new Database(config);
  const app = express();
  app.disable("x-powered-by");
  // No CORS headers: the client reaches the API through a same-origin proxy.
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "32kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      llmConfigured: Boolean(config.openaiApiKey),
      model: config.openaiApiKey ? config.openaiModel : null,
    });
  });
  app.use("/api/documents", documentRouter(db, config));
  app.use("/api/analyses", analysisRouter(db, config));
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = clientErrorStatus(error);
    if (status === 413) {
      res.status(413).json({ error: "The request body is too large." });
      return;
    }
    if (status) {
      res.status(status).json({ error: "The request could not be parsed." });
      return;
    }
    // Internal details stay in the server log, never in the response.
    console.error(error);
    res.status(500).json({ error: "Unexpected server error." });
  });
  return { app, db };
}

function clientErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("status" in error)) return null;
  const { status } = error;
  return typeof status === "number" && status >= 400 && status < 500 ? status : null;
}
