import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../.env") });

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://twiggy:twiggy@127.0.0.1:5432/twiggy_genie_test";
process.env.API_HOST = "127.0.0.1";
process.env.API_PORT = "43124";
process.env.WEB_ORIGIN = "http://127.0.0.1:43123";
process.env.LLM_PROVIDER = "deterministic";
