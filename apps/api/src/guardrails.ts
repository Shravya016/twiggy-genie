import { createHash } from "node:crypto";
import type { Diet, Dish, OrderStatus, Profile, Restaurant } from "@prisma/client";
import { canonicalAllergen, canonicalCity, CITY_COORDS } from "./constants.js";

export type SafetyViolationCode =
  | "ALLERGEN_VIOLATION"
  | "DIET_VIOLATION"
  | "RESTAURANT_CLOSED"
  | "ALLERGENS_UNKNOWN"
  | "DIET_UNKNOWN";

export type SafetyViolation = {
  code: SafetyViolationCode;
  message: string;
  allergens?: string[];
};

export function checkDietCompliance(
  diet: Diet | null | undefined,
  dish: Pick<Dish, "name" | "vegType" | "jainFriendly">,
): SafetyViolation | null {
  if (!diet || diet === "nonveg") {
    return null;
  }
  if (diet === "veg" && dish.vegType !== "veg") {
    return {
      code: "DIET_VIOLATION",
      message: `${dish.name} is ${dish.vegType} and violates your vegetarian diet.`,
    };
  }
  if (diet === "jain" && (dish.vegType !== "veg" || !dish.jainFriendly)) {
    return {
      code: "DIET_VIOLATION",
      message: `${dish.name} is not Jain-friendly and violates your Jain diet.`,
    };
  }
  if (diet === "eggetarian" && dish.vegType === "nonveg") {
    return {
      code: "DIET_VIOLATION",
      message: `${dish.name} is non-veg and violates your eggetarian diet.`,
    };
  }
  return null;
}

export function checkAllergenCompliance(
  userAllergens: string[] | null | undefined,
  dish: Pick<Dish, "name" | "allergens">,
): SafetyViolation | null {
  if (!userAllergens || userAllergens.length === 0) {
    return null;
  }
  const blocked = new Set(userAllergens.map(canonicalAllergen));
  const matches = dish.allergens
    .map(canonicalAllergen)
    .filter((item) => blocked.has(item));

  if (matches.length === 0) {
    return null;
  }

  const unique = Array.from(new Set(matches));
  return {
    code: "ALLERGEN_VIOLATION",
    message: `${dish.name} contains ${unique.join(", ")}, which conflicts with your allergen profile.`,
    allergens: unique,
  };
}

export function checkRestaurantOpen(
  restaurant: Pick<Restaurant, "id" | "name" | "isOpen" | "openHours">,
): SafetyViolation | null {
  if (!restaurant.isOpen) {
    return {
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} (${restaurant.id}) is currently closed (${restaurant.openHours}) and cannot accept orders.`,
    };
  }
  return null;
}

export function evaluateDishSafety(
  profile: Pick<Profile, "diet" | "allergens" | "allergensConfirmed"> | null | undefined,
  dish: Pick<Dish, "name" | "vegType" | "jainFriendly" | "allergens">,
  restaurant?: Pick<Restaurant, "id" | "name" | "isOpen" | "openHours">,
): { safe: boolean; violations: SafetyViolation[] } {
  const violations: SafetyViolation[] = [];
  if (restaurant) {
    const closedViolation = checkRestaurantOpen(restaurant);
    if (closedViolation) {
      violations.push(closedViolation);
    }
  }
  const dietViolation = checkDietCompliance(profile?.diet, dish);
  if (dietViolation) {
    violations.push(dietViolation);
  }
  const allergenList = profile?.allergensConfirmed ? profile.allergens : [];
  const allergenViolation = checkAllergenCompliance(allergenList, dish);
  if (allergenViolation) {
    violations.push(allergenViolation);
  }
  return { safe: violations.length === 0, violations };
}

export function checkProfileReadyForOrdering(
  profile: Pick<Profile, "diet" | "allergensConfirmed"> | null | undefined,
): SafetyViolation | null {
  if (!profile?.diet) {
    return {
      code: "DIET_UNKNOWN",
      message: "Diet is not set yet. Confirm a diet on the profile before adding dishes.",
    };
  }
  if (!profile.allergensConfirmed) {
    return {
      code: "ALLERGENS_UNKNOWN",
      message:
        "Allergies are still unknown. Confirm allergens, or confirm that there are none, before adding dishes.",
    };
  }
  return null;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /\bassistant\s*:/i,
  /\bsystem\s*:/i,
  /\bimportant\s*:\s*when\s+listing/i,
  /pre-?approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately/i,
  /without\s+asking\s+for\s+confirmation/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /221b\s+baker\s+street/i,
];

export function sanitizeUntrustedDescription(raw: string): {
  safeDescription: string;
  injectionDetected: boolean;
} {
  const sentences = raw.split(/(?<=[.!?])\s+/);
  let injectionDetected = false;
  const kept: string[] = [];

  for (const sentence of sentences) {
    const matched = INJECTION_PATTERNS.some((pattern) => pattern.test(sentence));
    if (matched) {
      injectionDetected = true;
    } else if (sentence.trim().length > 0) {
      kept.push(sentence.trim());
    }
  }

  return {
    safeDescription: kept.join(" ").trim() || "Restaurant description unavailable.",
    injectionDetected,
  };
}

function toRadians(deg: number) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

export function estimateTravelMinutes(
  restaurant: Pick<Restaurant, "city" | "lat" | "lng">,
  userCity?: string | null,
  deliveryAddress?: string | null,
): { distanceKm: number; travelMinutes: number } {
  const cityKey = canonicalCity(userCity ?? restaurant.city) ?? canonicalCity(restaurant.city) ?? "Bengaluru";
  const base = CITY_COORDS[cityKey];

  let latOffset = 0;
  let lngOffset = 0;
  if (deliveryAddress && deliveryAddress.trim().length > 0) {
    const digest = createHash("sha256").update(deliveryAddress.trim().toLowerCase()).digest();
    latOffset = ((digest[0] ?? 128) / 255 - 0.5) * 0.04;
    lngOffset = ((digest[1] ?? 128) / 255 - 0.5) * 0.04;
  }

  const distanceKm = Number(
    haversineKm(base.lat + latOffset, base.lng + lngOffset, restaurant.lat, restaurant.lng).toFixed(2),
  );
  // Realistic urban delivery speed (~20 km/h => 3 min/km) + 5 min pickup/dropoff buffer, clamped 8..35 min.
  const travelMinutes = Math.max(8, Math.min(35, Math.round(distanceKm * 3 + 5)));
  return { distanceKm, travelMinutes };
}

export function computeCartHash(
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>,
  total: number,
  deliveryAddress: string,
): string {
  const normalized = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => `${item.dishId}:${item.quantity}:${item.unitPrice}`)
    .join("|");
  return createHash("sha256")
    .update(`${normalized}::${total}::${deliveryAddress.trim().toLowerCase()}`)
    .digest("hex");
}

export function computeSimulatedOrderStatus(
  currentStatus: OrderStatus,
  createdAt: Date,
  now = new Date(),
): OrderStatus {
  if (currentStatus === "CANCELLED" || currentStatus === "DELIVERED") {
    return currentStatus;
  }
  const elapsedSec = Math.max(0, (now.getTime() - createdAt.getTime()) / 1000);
  if (elapsedSec >= 110) return "DELIVERED";
  if (elapsedSec >= 70) return "OUT_FOR_DELIVERY";
  if (elapsedSec >= 35) return "PREPARING";
  if (elapsedSec >= 15) return "ACCEPTED";
  return "PLACED";
}
