import fs from "node:fs";
import path from "node:path";

export type AppConfig = {
  port: number;
  maxFileBytes: number;
  maxFiles: number;
  databasePath: string;
  uploadDir: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  maxStoredChars: number;
  maxExcerptChars: number;
};

function loadEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index <= 0) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const cwd = process.cwd();
  loadEnvFile(path.resolve(cwd, ".env"));
  loadEnvFile(path.resolve(cwd, "../.env"));

  const databasePath = path.resolve(cwd, process.env.DATABASE_PATH ?? "./data/workbench.sqlite");
  const uploadDir = path.resolve(cwd, process.env.UPLOAD_DIR ?? "./data/uploads");

  return {
    port: Number(process.env.PORT ?? 4000),
    maxFileBytes: Number(process.env.MAX_FILE_BYTES ?? 5 * 1024 * 1024),
    maxFiles: Number(process.env.MAX_FILES ?? 8),
    databasePath,
    uploadDir,
    openaiApiKey: process.env.OPENAI_API_KEY?.trim() ?? "",
    openaiBaseUrl: (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, ""),
    openaiModel: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
    maxStoredChars: 100_000,
    maxExcerptChars: 4_000,
    ...overrides,
  };
}
