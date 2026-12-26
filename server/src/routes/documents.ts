import { Router } from "express";
import multer from "multer";
import type { AppConfig } from "../config.js";
import type { Database } from "../db.js";
import type { DocumentSummary, UploadResponse } from "../types.js";
import { ingestFile, removeUpload } from "../pipeline/ingest.js";

export function documentRouter(db: Database, config: AppConfig): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: config.maxFiles, fileSize: config.maxFileBytes },
  });

  router.get("/", (_req, res) => {
    res.json({ documents: db.listDocuments() });
  });

  router.post("/", (req, res, next) => {
    upload.array("files", config.maxFiles)(req, res, async (error) => {
      if (error) {
        const message = error instanceof multer.MulterError
          ? error.code === "LIMIT_FILE_SIZE"
            ? `Each file must be under ${Math.round(config.maxFileBytes / (1024 * 1024))} MB.`
            : error.code === "LIMIT_FILE_COUNT"
              ? `Upload at most ${config.maxFiles} files at a time.`
              : error.message
          : "The upload could not be read.";
        res.status(400).json({ error: message });
        return;
      }

      const files = req.files;
      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({ error: "Choose at least one document to upload." });
        return;
      }

      try {
        const documents: DocumentSummary[] = [];
        const rejected: UploadResponse["rejected"] = [];
        for (const file of files) {
          const outcome = await ingestFile(config, {
            originalName: file.originalname,
            mimeType: file.mimetype,
            size: file.size,
            buffer: file.buffer,
          });
          if (!outcome.ok) {
            rejected.push({ filename: outcome.filename, error: outcome.error });
            continue;
          }
          try {
            db.insertDocument(outcome.document, outcome.facts);
          } catch (failure) {
            // Do not leave bytes on disk that no database row points to.
            removeUpload(config.uploadDir, outcome.document.storedName);
            throw failure;
          }
          documents.push(...db.getDocuments([outcome.document.id]));
        }
        res.status(201).json({ documents, rejected } satisfies UploadResponse);
      } catch (failure) {
        next(failure);
      }
    });
  });

  router.delete("/:id", (req, res) => {
    const storedName = db.getStoredName(req.params.id);
    if (!storedName) {
      res.status(404).json({ error: "Document not found." });
      return;
    }
    db.deleteDocument(req.params.id);
    removeUpload(config.uploadDir, storedName);
    res.status(204).end();
  });

  return router;
}
