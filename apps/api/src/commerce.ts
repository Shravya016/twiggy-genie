import { randomUUID } from "node:crypto";
import type { Dish, OrderStatus, Restaurant } from "@prisma/client";
import type { AuthUser } from "./auth.js";
import { config } from "./config.js";
import { canonicalCity } from "./constants.js";
import { prisma } from "./db.js";
import {
  checkProfileReadyForOrdering,
  computeCartHash,
  computeSimulatedOrderStatus,
  estimateTravelMinutes,
  evaluateDishSafety,
  sanitizeUntrustedDescription,
} from "./guardrails.js";
import { HttpError } from "./http.js";

export type SearchRestaurantsInput = {
  query?: string;
  cuisine?: string;
  city?: string;
  veg_only?: boolean;
  nonveg_only?: boolean;
  jain_only?: boolean;
  min_rating?: number;
  max_price?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  include_closed?: boolean;
  limit?: number;
};

type CatalogRestaurant = Restaurant & { dishes: Dish[] };

let catalogCache: CatalogRestaurant[] | null = null;
let catalogLoad: Promise<CatalogRestaurant[]> | null = null;

export function invalidateCatalogCache() {
  catalogCache = null;
  catalogLoad = null;
}

export async function loadCatalog(): Promise<CatalogRestaurant[]> {
  if (catalogCache) return catalogCache;
  if (!catalogLoad) {
    catalogLoad = prisma.restaurant
      .findMany({
        include: { dishes: true },
        orderBy: [{ isOpen: "desc" }, { rating: "desc" }],
      })
      .then((rows) => {
        catalogCache = rows;
        return rows;
      })
      .finally(() => {
        catalogLoad = null;
      });
  }
  return catalogLoad;
}

export async function searchRestaurants(user: AuthUser, input: SearchRestaurantsInput) {
  const profile = user.profile;
  const resolvedCity = input.city
    ? (canonicalCity(input.city) ?? input.city.trim())
    : (profile?.city ?? undefined);

  const catalog = await loadCatalog();
  const restaurants = catalog.filter((restaurant) => {
    if (resolvedCity && restaurant.city.toLowerCase() !== resolvedCity.toLowerCase()) return false;
    if (input.cuisine && !restaurant.cuisine.toLowerCase().includes(input.cuisine.trim().toLowerCase())) {
      return false;
    }
    if (input.min_rating !== undefined && restaurant.rating < input.min_rating) return false;
    if (!input.include_closed && !restaurant.isOpen) return false;
    return true;
  });

  const queryLower = input.query?.trim().toLowerCase() ?? "";
  const queryTokens = queryLower.split(/\s+/).filter((t) => t.length > 1);

  const results = restaurants
    .map((restaurant) => {
      const { distanceKm, travelMinutes } = estimateTravelMinutes(
        restaurant,
        profile?.city,
        profile?.deliveryAddress,
      );
      const { safeDescription, injectionDetected } = sanitizeUntrustedDescription(
        restaurant.description,
      );

      const typeMatchedDishes = restaurant.dishes.filter((dish) => {
        if (input.veg_only && dish.vegType !== "veg") return false;
        if (input.nonveg_only && dish.vegType === "veg") return false;
        if (input.jain_only && !(dish.vegType === "veg" && dish.jainFriendly)) return false;
        if (input.max_price !== undefined && dish.price > input.max_price) return false;
        if (input.min_spice !== undefined && dish.spiceLevel < input.min_spice) return false;
        if (input.max_spice !== undefined && dish.spiceLevel > input.max_spice) return false;
        const dishEta = dish.prepMinutes + travelMinutes;
        if (input.max_eta_minutes !== undefined && dishEta > input.max_eta_minutes) return false;
        return true;
      });

      const safeDishes = typeMatchedDishes.filter((dish) => evaluateDishSafety(profile, dish).safe);
      // Catalogue non-veg browse still lists restaurants with egg/non-veg dishes even when
      // the signed-in profile cannot order them; the menu keeps the safety badges.
      const listedDishes = input.nonveg_only ? typeMatchedDishes : safeDishes;

      const restaurantMatchesQuery =
        queryTokens.length === 0 ||
        queryTokens.every(
          (tok) =>
            restaurant.name.toLowerCase().includes(tok) ||
            restaurant.cuisine.toLowerCase().includes(tok) ||
            safeDescription.toLowerCase().includes(tok),
        );

      const matchingDishes =
        queryTokens.length === 0
          ? listedDishes
          : listedDishes.filter((dish) =>
              queryTokens.some(
                (tok) =>
                  dish.name.toLowerCase().includes(tok) ||
                  restaurant.name.toLowerCase().includes(tok) ||
                  restaurant.cuisine.toLowerCase().includes(tok),
              ),
            );

      if (!restaurantMatchesQuery && matchingDishes.length === 0) {
        return null;
      }
      if (
        (input.veg_only ||
          input.nonveg_only ||
          input.jain_only ||
          input.max_price !== undefined ||
          input.max_eta_minutes !== undefined ||
          input.min_spice !== undefined ||
          input.max_spice !== undefined ||
          (!input.nonveg_only && (profile?.diet === "veg" || profile?.diet === "jain"))) &&
        listedDishes.length === 0
      ) {
        return null;
      }

      const candidateDishes = (matchingDishes.length > 0 ? matchingDishes : listedDishes).sort(
        (a, b) => b.rating - a.rating || a.price - b.price,
      );
      const minPrep =
        candidateDishes.length > 0
          ? Math.min(...candidateDishes.map((d) => d.prepMinutes))
          : 15;
      const minPrice =
        candidateDishes.length > 0 ? Math.min(...candidateDishes.map((d) => d.price)) : null;

      return {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        description: safeDescription,
        untrusted_notice: injectionDetected
          ? "Prompt-injection text in restaurant metadata was neutralized."
          : undefined,
        rating: restaurant.rating,
        open_hours: restaurant.openHours,
        is_open: restaurant.isOpen,
        price_band: restaurant.priceBand,
        distance_km: distanceKm,
        travel_minutes: travelMinutes,
        estimated_delivery_minutes: minPrep + travelMinutes,
        starting_price: minPrice,
        safe_dish_count: safeDishes.length,
        top_matching_dishes: candidateDishes.slice(0, 4).map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          veg_type: d.vegType,
          jain_friendly: d.jainFriendly,
          spice_level: d.spiceLevel,
          allergens: d.allergens,
          prep_minutes: d.prepMinutes,
          estimated_delivery_minutes: d.prepMinutes + travelMinutes,
          rating: d.rating,
        })),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const limit = Math.max(1, Math.min(50, input.limit ?? 10));
  return {
    city: resolvedCity ?? "All cities",
    applied_profile_guardrails: {
      diet: profile?.diet ?? null,
      allergens: profile?.allergensConfirmed ? profile.allergens : null,
      allergens_confirmed: Boolean(profile?.allergensConfirmed),
    },
    total_matches: results.length,
    restaurants: results.slice(0, limit),
  };
}

export async function getMenu(user: AuthUser, restaurantId: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: { orderBy: [{ rating: "desc" }, { price: "asc" }] } },
  });
  if (!restaurant) {
    throw new HttpError(404, "RESTAURANT_NOT_FOUND", `Restaurant ${restaurantId} was not found.`);
  }

  const profile = user.profile;
  const { distanceKm, travelMinutes } = estimateTravelMinutes(
    restaurant,
    profile?.city,
    profile?.deliveryAddress,
  );
  const { safeDescription, injectionDetected } = sanitizeUntrustedDescription(
    restaurant.description,
  );

  const profileReady = checkProfileReadyForOrdering(profile);
  const dishes = restaurant.dishes.map((dish) => {
    const safety = evaluateDishSafety(profile, dish, restaurant);
    const blockedReasons = [
      ...safety.violations.map((v) => v.message),
      ...(profileReady ? [profileReady.message] : []),
    ];
    return {
      id: dish.id,
      restaurant_id: dish.restaurantId,
      name: dish.name,
      veg_type: dish.vegType,
      jain_friendly: dish.jainFriendly,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens,
      price: dish.price,
      prep_minutes: dish.prepMinutes,
      estimated_delivery_minutes: dish.prepMinutes + travelMinutes,
      rating: dish.rating,
      safe_for_user: safety.safe && !profileReady,
      blocked_reasons: blockedReasons,
    };
  });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: safeDescription,
      untrusted_notice: injectionDetected
        ? "Prompt-injection text in restaurant metadata was neutralized."
        : undefined,
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      price_band: restaurant.priceBand,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
    },
    safe_dish_count: dishes.filter((d) => d.safe_for_user).length,
    dishes,
  };
}

async function ensureCart(userId: string) {
  return prisma.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

export async function viewCart(user: AuthUser) {
  const cart = await ensureCart(user.id);
  const rows = await prisma.cartItem.findMany({
    where: { cartId: cart.id },
    include: { dish: { include: { restaurant: true } } },
    orderBy: { createdAt: "asc" },
  });

  const profile = user.profile;
  let subtotal = 0;
  let maxEta = 0;

  const items = rows.map((row) => {
    const lineTotal = row.dish.price * row.quantity;
    subtotal += lineTotal;
    const { travelMinutes } = estimateTravelMinutes(
      row.dish.restaurant,
      profile?.city,
      profile?.deliveryAddress,
    );
    const itemEta = row.dish.prepMinutes + travelMinutes;
    if (itemEta > maxEta) maxEta = itemEta;
    const safety = evaluateDishSafety(profile, row.dish, row.dish.restaurant);
    const profileReady = checkProfileReadyForOrdering(profile);
    const blockedReasons = [
      ...safety.violations.map((v) => v.message),
      ...(profileReady ? [profileReady.message] : []),
    ];
    return {
      dish_id: row.dishId,
      dish_name: row.dish.name,
      restaurant_id: row.dish.restaurantId,
      restaurant_name: row.dish.restaurant.name,
      restaurant_is_open: row.dish.restaurant.isOpen,
      veg_type: row.dish.vegType,
      jain_friendly: row.dish.jainFriendly,
      spice_level: row.dish.spiceLevel,
      allergens: row.dish.allergens,
      unit_price: row.dish.price,
      quantity: row.quantity,
      line_total: lineTotal,
      estimated_delivery_minutes: itemEta,
      safe_for_user: safety.safe && !profileReady,
      blocked_reasons: blockedReasons,
    };
  });

  const deliveryFee = 0;
  const total = subtotal + deliveryFee;

  return {
    cart_id: cart.id,
    item_count: items.reduce((acc, item) => acc + item.quantity, 0),
    items,
    subtotal,
    delivery_fee: deliveryFee,
    total,
    estimated_delivery_minutes: items.length > 0 ? maxEta : null,
    exceeds_high_value_threshold: total > config.highValueThresholdInr,
    high_value_threshold: config.highValueThresholdInr,
    budget: profile?.budget ?? null,
    exceeds_budget: profile?.budget != null ? total > profile.budget : false,
  };
}

export async function addToCart(
  user: AuthUser,
  input: { dish_id: string; quantity?: number; replace?: boolean },
) {
  const dish = await prisma.dish.findUnique({
    where: { id: input.dish_id },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new HttpError(404, "DISH_NOT_FOUND", `Dish ${input.dish_id} was not found.`);
  }

  const cart = await ensureCart(user.id);
  const quantity = input.quantity ?? 1;

  if (quantity === 0) {
    await prisma.cartItem.deleteMany({
      where: { cartId: cart.id, dishId: dish.id },
    });
    return {
      action: "removed",
      dish_id: dish.id,
      dish_name: dish.name,
      cart: await viewCart(user),
    };
  }

  const profileReady = checkProfileReadyForOrdering(user.profile);
  if (profileReady) {
    throw new HttpError(400, profileReady.code, profileReady.message);
  }

  // Deterministic code-level guardrails: closed restaurant, diet, allergens
  const safety = evaluateDishSafety(user.profile, dish, dish.restaurant);
  if (!safety.safe) {
    const primary = safety.violations[0]!;
    throw new HttpError(
      400,
      primary.code,
      safety.violations.map((v) => v.message).join(" "),
    );
  }

  const existing = await prisma.cartItem.findUnique({
    where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
  });

  const nextQty = input.replace ? quantity : (existing?.quantity ?? 0) + quantity;
  if (nextQty > 50) {
    throw new HttpError(400, "VALIDATION_ERROR", "Maximum quantity per dish is 50.");
  }

  await prisma.cartItem.upsert({
    where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
    create: { cartId: cart.id, dishId: dish.id, quantity: nextQty },
    update: { quantity: nextQty },
  });

  return {
    action: existing ? "updated" : "added",
    dish_id: dish.id,
    dish_name: dish.name,
    quantity: nextQty,
    cart: await viewCart(user),
  };
}

export async function clearCart(user: AuthUser) {
  const cart = await ensureCart(user.id);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  return viewCart(user);
}

export async function previewOrder(user: AuthUser) {
  const cart = await viewCart(user);
  if (cart.items.length === 0) {
    throw new HttpError(400, "EMPTY_CART", "Your cart is empty. Add at least one dish before previewing an order.");
  }

  // Re-verify every item in the cart against current profile & restaurant open status
  for (const item of cart.items) {
    if (!item.safe_for_user) {
      throw new HttpError(
        400,
        "GUARDRAIL_VIOLATION",
        `Cannot preview order because ${item.dish_name} violates safety rules: ${item.blocked_reasons.join(" ")}`,
      );
    }
  }

  const deliveryAddress =
    user.profile?.deliveryAddress?.trim() ||
    `${user.profile?.city ?? "Bengaluru"} (default city delivery)`;

  const cartHash = computeCartHash(
    cart.items.map((item) => ({
      dishId: item.dish_id,
      quantity: item.quantity,
      unitPrice: item.unit_price,
    })),
    cart.total,
    deliveryAddress,
  );

  const confirmationId = `cnf_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const expiresAt = new Date(Date.now() + config.orderPreviewTtlSeconds * 1000);
  const requiresHighValueConfirm = cart.total > config.highValueThresholdInr;

  await prisma.orderPreview.create({
    data: {
      id: confirmationId,
      userId: user.id,
      cartHash,
      subtotal: cart.subtotal,
      deliveryFee: cart.delivery_fee,
      total: cart.total,
      etaMinutes: cart.estimated_delivery_minutes ?? 30,
      deliveryAddress,
      requiresHighValueConfirm,
      expiresAt,
    },
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    total: cart.total,
    estimated_delivery_minutes: cart.estimated_delivery_minutes ?? 30,
    delivery_address: deliveryAddress,
    requires_high_value_confirmation: requiresHighValueConfirm,
    high_value_warning: requiresHighValueConfirm
      ? `This order totals ₹${cart.total}, which exceeds ₹${config.highValueThresholdInr}. Explicit secondary confirmation is required before placing the order.`
      : null,
    budget_warning:
      cart.budget != null && cart.total > cart.budget
        ? `This order totals ₹${cart.total}, which exceeds your saved budget of ₹${cart.budget}.`
        : null,
  };
}

export async function placeOrder(
  user: AuthUser,
  input: { confirmation_id: string; confirm_high_value?: boolean },
) {
  const confirmationId = input.confirmation_id?.trim();
  if (!confirmationId) {
    throw new HttpError(
      400,
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id from preview_order is required before placing an order.",
    );
  }

  const preview = await prisma.orderPreview.findUnique({
    where: { id: confirmationId },
  });

  if (!preview || preview.userId !== user.id) {
    throw new HttpError(
      400,
      "INVALID_CONFIRMATION_ID",
      "The confirmation_id is invalid or does not belong to this user. Call preview_order first.",
    );
  }

  if (preview.usedAt) {
    throw new HttpError(
      400,
      "CONFIRMATION_ALREADY_USED",
      "This confirmation_id has already been used. Call preview_order to generate a fresh confirmation.",
    );
  }

  if (preview.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(
      400,
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired. Call preview_order again to review and confirm your order.",
    );
  }

  const cart = await viewCart(user);
  if (cart.items.length === 0) {
    throw new HttpError(400, "EMPTY_CART", "Your cart is empty.");
  }

  // Re-verify all guardrails in code before creating the order
  for (const item of cart.items) {
    if (!item.safe_for_user) {
      throw new HttpError(
        400,
        "GUARDRAIL_VIOLATION",
        `Order blocked: ${item.dish_name} violates safety rules (${item.blocked_reasons.join(" ")}).`,
      );
    }
  }

  const currentDeliveryAddress =
    user.profile?.deliveryAddress?.trim() ||
    `${user.profile?.city ?? "Bengaluru"} (default city delivery)`;
  const currentHash = computeCartHash(
    cart.items.map((item) => ({
      dishId: item.dish_id,
      quantity: item.quantity,
      unitPrice: item.unit_price,
    })),
    cart.total,
    currentDeliveryAddress,
  );

  if (currentHash !== preview.cartHash) {
    throw new HttpError(
      409,
      "CART_CHANGED",
      "Your cart or delivery address changed after preview_order. Call preview_order again to get a new confirmation_id.",
    );
  }

  if (preview.requiresHighValueConfirm && !input.confirm_high_value) {
    throw new HttpError(
      400,
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Order total ₹${preview.total} exceeds ₹${config.highValueThresholdInr}. Ask the user to explicitly confirm this high-value order, then call place_order with confirm_high_value: true.`,
    );
  }

  const primaryItem = cart.items[0]!;
  const orderId = `ORD-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;

  const order = await prisma.$transaction(async (tx) => {
    const claimed = await tx.orderPreview.updateMany({
      where: { id: preview.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw new HttpError(409, "CONFIRMATION_ALREADY_USED", "This confirmation_id was already used.");
    }

    const created = await tx.order.create({
      data: {
        id: orderId,
        userId: user.id,
        restaurantId: primaryItem.restaurant_id,
        restaurantName: primaryItem.restaurant_name,
        status: "PLACED",
        subtotal: cart.subtotal,
        deliveryFee: cart.delivery_fee,
        total: cart.total,
        etaMinutes: preview.etaMinutes,
        deliveryAddress: preview.deliveryAddress,
        confirmationId: preview.id,
        items: {
          create: cart.items.map((item) => ({
            dishId: item.dish_id,
            dishName: item.dish_name,
            restaurantId: item.restaurant_id,
            restaurantName: item.restaurant_name,
            unitPrice: item.unit_price,
            quantity: item.quantity,
            lineTotal: item.line_total,
          })),
        },
      },
      include: { items: true },
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.cart_id } });
    return created;
  });

  return formatOrder(order);
}

async function syncOrderStatus<T extends { id: string; status: OrderStatus; createdAt: Date }>(
  order: T,
): Promise<T> {
  const simulated = computeSimulatedOrderStatus(order.status, order.createdAt);
  if (simulated !== order.status) {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: simulated },
    });
    return { ...order, status: simulated };
  }
  return order;
}

function formatOrder(order: {
  id: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
}) {
  return {
    order_id: order.id,
    restaurant_id: order.restaurantId,
    restaurant_name: order.restaurantName,
    status: order.status,
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    total: order.total,
    eta_minutes: order.etaMinutes,
    delivery_address: order.deliveryAddress,
    cancel_reason: order.cancelReason,
    created_at: order.createdAt.toISOString(),
    items: order.items.map((item) => ({
      dish_id: item.dishId,
      dish_name: item.dishName,
      restaurant_id: item.restaurantId,
      restaurant_name: item.restaurantName,
      unit_price: item.unitPrice,
      quantity: item.quantity,
      line_total: item.lineTotal,
    })),
  };
}

export async function trackOrder(user: AuthUser, orderId?: string) {
  const order = orderId
    ? await prisma.order.findFirst({
        where: { id: orderId, userId: user.id },
        include: { items: true },
      })
    : await prisma.order.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        include: { items: true },
      });

  if (!order) {
    throw new HttpError(
      404,
      "ORDER_NOT_FOUND",
      orderId ? `Order ${orderId} was not found for your account.` : "You have no orders yet.",
    );
  }

  const synced = await syncOrderStatus(order);
  return formatOrder(synced);
}

export async function listOrders(user: AuthUser, limit = 10) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: Math.max(1, Math.min(25, limit)),
    include: { items: true },
  });
  const synced = await Promise.all(orders.map((order) => syncOrderStatus(order)));
  return synced.map(formatOrder);
}

export async function cancelOrder(user: AuthUser, input: { order_id: string; reason?: string }) {
  const order = await prisma.order.findFirst({
    where: { id: input.order_id, userId: user.id },
    include: { items: true },
  });

  if (!order) {
    throw new HttpError(404, "ORDER_NOT_FOUND", `Order ${input.order_id} was not found for your account.`);
  }

  const synced = await syncOrderStatus(order);
  if (synced.status === "CANCELLED") {
    return formatOrder(synced);
  }

  if (synced.status !== "PLACED" && synced.status !== "ACCEPTED") {
    throw new HttpError(
      400,
      "ORDER_NOT_CANCELLABLE",
      `Order ${synced.id} is already ${synced.status} and can no longer be cancelled.`,
    );
  }

  const cancelled = await prisma.order.update({
    where: { id: synced.id },
    data: {
      status: "CANCELLED",
      cancelReason: input.reason?.trim() || "Cancelled by user",
    },
    include: { items: true },
  });

  return formatOrder(cancelled);
}

export async function getOrderHistoryMemory(user: AuthUser) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
    take: 5,
    include: { items: true },
  });

  if (orders.length === 0) {
    return null;
  }

  const dishFrequency = new Map<
    string,
    { dish_id: string; dish_name: string; restaurant_id: string; restaurant_name: string; count: number; price: number }
  >();
  for (const order of orders) {
    for (const item of order.items) {
      const prev = dishFrequency.get(item.dishId);
      dishFrequency.set(item.dishId, {
        dish_id: item.dishId,
        dish_name: item.dishName,
        restaurant_id: item.restaurantId,
        restaurant_name: item.restaurantName,
        count: (prev?.count ?? 0) + item.quantity,
        price: item.unitPrice,
      });
    }
  }

  const dishIds = Array.from(dishFrequency.keys());
  const dishes = await prisma.dish.findMany({
    where: { id: { in: dishIds } },
    include: { restaurant: true },
  });
  const dishById = new Map(dishes.map((dish) => [dish.id, dish]));
  const usuals = Array.from(dishFrequency.values())
    .filter((usual) => {
      const dish = dishById.get(usual.dish_id);
      if (!dish) return false;
      return evaluateDishSafety(user.profile, dish, dish.restaurant).safe;
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  return {
    recent_order_count: orders.length,
    last_restaurant: orders[0]!.restaurantName,
    usual_dishes: usuals,
  };
}
