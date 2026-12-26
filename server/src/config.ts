import fs from "node:fs";
import path from "node:path";

export type LlmConfig = {
  llmApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
};

export type AppConfig = LlmConfig & {
  host: string;
  port: number;
  maxFileBytes: number;
  maxFiles: number;
  databasePath: string;
  uploadDir: string;
  maxStoredChars: number;
  maxAnalysedChars: number;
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

/** Gemini is used when its key is set, otherwise OpenAI. Both speak the same chat-completions format. */
export function resolveLlm(env: Record<string, string | undefined>): LlmConfig {
  const read = (name: string, fallback = ""): string => env[name]?.trim() || fallback;
  const geminiKey = read("GEMINI_API_KEY");
  if (geminiKey) {
    return {
      llmApiKey: geminiKey,
      llmBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      llmModel: read("GEMINI_MODEL", "gemini-3.8-flash"),
    };
  }
  return {
    llmApiKey: read("OPENAI_API_KEY"),
    llmBaseUrl: read("OPENAI_BASE_URL", "https://api.openai.com/v1").replace(/\/$/, ""),
    llmModel: read("OPENAI_MODEL", "gpt-4o-mini"),
  };
}

function positiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const cwd = process.cwd();
  loadEnvFile(path.resolve(cwd, ".env"));
  loadEnvFile(path.resolve(cwd, "../.env"));

  const databasePath = path.resolve(cwd, process.env.DATABASE_PATH ?? "./data/workbench.sqlite");
  const uploadDir = path.resolve(cwd, process.env.UPLOAD_DIR ?? "./data/uploads");

  return {
    host: process.env.HOST ?? "127.0.0.1",
    port: positiveInt("PORT", 4000),
    maxFileBytes: positiveInt("MAX_FILE_BYTES", 5 * 1024 * 1024),
    maxFiles: positiveInt("MAX_FILES", 8),
    databasePath,
    uploadDir,
    ...resolveLlm(process.env),
    maxStoredChars: 100_000,
    maxAnalysedChars: 1_000_000,
    maxExcerptChars: 4_000,
    ...overrides,
  };
}
