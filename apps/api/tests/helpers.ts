import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "../src/db.js";
import { seedCatalog } from "../src/seed.js";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function resetDatabase() {
  execSync("npx prisma migrate deploy", {
    cwd: apiRoot,
    stdio: "pipe",
    env: process.env,
  });
  await prisma.accessToken.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.profile.deleteMany();
  await prisma.user.deleteMany();
  await seedCatalog();
}

export function parseMcpResponse(response: { text: string; headers: Record<string, unknown> }) {
  const text = response.text;
  const contentType = String(response.headers["content-type"] ?? "");
  if (contentType.includes("application/json")) {
    return JSON.parse(text) as Record<string, unknown>;
  }
  const dataLine = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  if (!dataLine) {
    throw new Error(`Unable to parse MCP response: ${text}`);
  }
  return JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;
}
