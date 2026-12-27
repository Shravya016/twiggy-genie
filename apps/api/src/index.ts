import { createApp } from "./app.js";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { loadCatalog } from "./commerce.js";
import { seedCatalog } from "./seed.js";

async function main() {
  await prisma.$connect();
  const seeded = await seedCatalog();
  await loadCatalog();
  const app = createApp();
  app.listen(config.port, config.host, () => {
    console.log(
      `Twiggy API listening on http://${config.host}:${config.port} with ${seeded.restaurantCount} restaurants and ${seeded.dishCount} dishes.`,
    );
  });
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
