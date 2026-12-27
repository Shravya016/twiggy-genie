import { spawnSync } from "node:child_process";

const attempts = 5;
const delayMs = 8000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

for (let attempt = 1; attempt <= attempts; attempt += 1) {
  const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
    stdio: "inherit",
    env: process.env,
  });
  if (result.status === 0) {
    process.exit(0);
  }
  if (attempt === attempts) {
    process.exit(result.status ?? 1);
  }
  console.error(`prisma migrate deploy failed (attempt ${attempt}/${attempts}); retrying after database wake-up`);
  await sleep(delayMs);
}
