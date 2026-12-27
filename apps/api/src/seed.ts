import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { prisma } from "./db.js";
import { config } from "./config.js";
import { invalidateCatalogCache } from "./commerce.js";

type RestaurantRecord = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
};

type DishRecord = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

async function readJson<T>(filePath: string): Promise<T> {
  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw) as T;
}

export async function seedCatalog(dataDir = config.dataDir) {
  const existingRestaurants = await prisma.restaurant.count();
  const existingDishes = await prisma.dish.count();
  if (existingRestaurants === 120 && existingDishes === 3000) {
    return { restaurantCount: existingRestaurants, dishCount: existingDishes };
  }

  invalidateCatalogCache();

  const restaurants = await readJson<RestaurantRecord[]>(path.join(dataDir, "restaurants.json"));
  const dishes = await readJson<DishRecord[]>(path.join(dataDir, "dishes.json"));

  if (restaurants.length !== 120) {
    throw new Error(`Expected 120 restaurants, found ${restaurants.length}`);
  }
  if (dishes.length !== 3000) {
    throw new Error(`Expected 3000 dishes, found ${dishes.length}`);
  }

  const restaurantIds = new Set(restaurants.map((row) => row.id));
  if (restaurantIds.size !== 120) {
    throw new Error("Restaurant IDs are not unique");
  }
  const dishIds = new Set(dishes.map((row) => row.id));
  if (dishIds.size !== 3000) {
    throw new Error("Dish IDs are not unique");
  }
  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(`Dish ${dish.id} references missing restaurant ${dish.restaurant_id}`);
    }
  }

  await prisma.restaurant.createMany({
    data: restaurants.map((restaurant) => ({
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: restaurant.description,
      lat: restaurant.lat,
      lng: restaurant.lng,
      rating: restaurant.rating,
      openHours: restaurant.open_hours,
      isOpen: restaurant.is_open,
      priceBand: restaurant.price_band,
    })),
    skipDuplicates: true,
  });

  await prisma.dish.createMany({
    data: dishes.map((dish) => ({
      id: dish.id,
      restaurantId: dish.restaurant_id,
      name: dish.name,
      vegType: dish.veg_type,
      jainFriendly: dish.jain_friendly,
      spiceLevel: dish.spice_level,
      allergens: dish.allergens,
      price: dish.price,
      prepMinutes: dish.prep_minutes,
      rating: dish.rating,
    })),
    skipDuplicates: true,
  });

  const restaurantCount = await prisma.restaurant.count();
  const dishCount = await prisma.dish.count();
  invalidateCatalogCache();
  return { restaurantCount, dishCount };
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  seedCatalog()
    .then((result) => {
      console.log(`Seeded ${result.restaurantCount} restaurants and ${result.dishCount} dishes.`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
