import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../.env") });
dotenv.config({ path: path.resolve(here, "../../../.env") });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

export const config = {
  databaseUrl: required("DATABASE_URL", "postgresql://twiggy:twiggy@127.0.0.1:5432/twiggy_genie"),
  host: process.env.API_HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? process.env.API_PORT ?? "43124"),
  webOrigin: process.env.WEB_ORIGIN ?? "http://127.0.0.1:43123",
  dataDir:
    process.env.DATA_DIR && process.env.DATA_DIR.trim().length > 0
      ? path.resolve(process.env.DATA_DIR)
      : path.resolve(here, "../../../data"),
  llm: {
    provider: (process.env.LLM_PROVIDER ?? "").trim().toLowerCase(),
    geminiApiKey: (process.env.GEMINI_API_KEY ?? "").trim(),
    geminiModel: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
    groqApiKey: (process.env.GROQ_API_KEY ?? "").trim(),
    groqModel: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
    openRouterApiKey: (process.env.OPENROUTER_API_KEY ?? "").trim(),
    openRouterModel: process.env.OPENROUTER_MODEL ?? "google/gemini-2.0-flash-001",
    openaiApiKey: (process.env.OPENAI_API_KEY ?? "").trim(),
    openaiModel: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
  },
  orderPreviewTtlSeconds: Number(process.env.ORDER_PREVIEW_TTL_SECONDS ?? "600"),
  highValueThresholdInr: Number(process.env.HIGH_VALUE_THRESHOLD_INR ?? "2000"),
};
