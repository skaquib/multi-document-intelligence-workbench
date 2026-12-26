import fs from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, type AppContext } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { AnalysisResult, DocumentSummary, UploadResponse } from "../src/types.js";

const samples = path.resolve(process.cwd(), "../samples");
let root: string;
let uploadDir: string;
let context: AppContext;
let server: Server;
let base: string;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-"));
  uploadDir = path.join(root, "uploads");
  context = createApp(loadConfig({
    databasePath: path.join(root, "test.sqlite"),
    uploadDir,
    maxFileBytes: 200_000,
    maxFiles: 5,
    openaiApiKey: "",
  }));
  await new Promise<void>((resolve) => {
    server = context.app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  context.db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

function upload(files: { name: string; body: string | Buffer }[]): Promise<Response> {
  const form = new FormData();
  for (const file of files) form.append("files", new Blob([new Uint8Array(Buffer.from(file.body))]), file.name);
  return fetch(`${base}/documents`, { method: "POST", body: form });
}

function analyse(body: string): Promise<Response> {
  return fetch(`${base}/analyses`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
}

describe("HTTP API", () => {
  it("uploads, analyses with traceable sources, reloads the run, and deletes", async () => {
    const names = ["application-form.txt", "licence-certificate.pdf", "financial-summary.csv"];
    const response = await upload(names.map((name) => ({ name, body: fs.readFileSync(path.join(samples, name)) })));
    expect(response.status).toBe(201);
    const { documents } = (await response.json()) as UploadResponse;
    expect(documents.map((doc) => doc.status)).toEqual(["ready", "ready", "ready"]);

    const ids = documents.map((doc) => doc.id);
    const created = await analyse(JSON.stringify({ prompt: "Highlight discrepancies in licence details.", documentIds: ids }));
    expect(created.status).toBe(201);
    const result = (await created.json()) as AnalysisResult;
    const licence = result.discrepancies.find((item) => item.field === "licence number");
    expect(licence?.sources.map((source) => source.documentName).sort()).toEqual(["application-form.txt", "licence-certificate.pdf"]);
    expect(licence?.sources.every((source) => ids.includes(source.documentId) && source.evidence)).toBe(true);
    expect(await (await fetch(`${base}/analyses/${result.id}`)).json()).toEqual(result);

    for (const id of ids) {
      expect((await fetch(`${base}/documents/${id}`, { method: "DELETE" })).status).toBe(204);
    }
    expect(fs.readdirSync(uploadDir)).toEqual([]);
  });

  it("keeps good files when others are unsupported, disguised, or corrupt", async () => {
    const response = await upload([
      { name: "ok.txt", body: "Company: Example Ltd" },
      { name: "photo.png", body: "x" },
      { name: "fake.pdf", body: "hello" },
      { name: "corrupt.pdf", body: "%PDF-1.4 broken" },
    ]);
    expect(response.status).toBe(201);
    const body = (await response.json()) as UploadResponse;
    expect(body.rejected.map((item) => item.filename)).toEqual(["photo.png", "fake.pdf"]);
    const status = (name: string): DocumentSummary | undefined => body.documents.find((doc) => doc.originalName === name);
    expect(status("ok.txt")?.status).toBe("ready");
    expect(status("corrupt.pdf")?.status).toBe("failed");
    expect(status("corrupt.pdf")?.error).toMatch(/could not be read/);
  });

  it("answers bad requests with a 4xx and a clear message", async () => {
    expect((await analyse("{not json")).status).toBe(400);
    expect((await analyse(JSON.stringify({ prompt: " ", documentIds: ["x"] }))).status).toBe(400);
    expect((await analyse(JSON.stringify({ prompt: "Compare", documentIds: ["missing"] }))).status).toBe(400);
    const large = await upload([{ name: "large.txt", body: "a".repeat(200_001) }]);
    expect(large.status).toBe(400);
    expect(((await large.json()) as { error: string }).error).toMatch(/must be under/);
    expect((await fetch(`${base}/nope`)).status).toBe(404);
  });

  it("does not expose internal error details", async () => {
    const original = context.db.listDocuments;
    context.db.listDocuments = () => { throw new Error("secret C:/path"); };
    const log = console.error;
    console.error = () => undefined;
    try {
      const response = await fetch(`${base}/documents`);
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain("secret");
    } finally {
      context.db.listDocuments = original;
      console.error = log;
    }
  });
});
