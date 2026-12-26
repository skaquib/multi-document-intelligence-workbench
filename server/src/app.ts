import cors from "cors";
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
  app.use(cors());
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
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    res.status(500).json({ error: message });
  });
  return { app, db };
}
