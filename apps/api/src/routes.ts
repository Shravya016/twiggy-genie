import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { runGenieTurn } from "./agent.js";
import { publicProfile, requireAuth } from "./auth.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getOrderHistoryMemory,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "./commerce.js";
import { canonicalCity, canonicalDiet } from "./constants.js";
import { createBearerToken, hashPassword, hashToken, verifyPassword } from "./crypto.js";
import { prisma } from "./db.js";
import { asyncHandler, HttpError } from "./http.js";
import { handleMcpRequest } from "./mcp.js";

const allergenItems = z.array(z.string().trim().min(1).max(40)).max(20);

const optionalName = z
  .string()
  .trim()
  .max(80)
  .optional()
  .nullable()
  .transform((value) => {
    if (value == null) {
      return null;
    }
    return value.length > 0 ? value : null;
  });

const signupSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(72),
  name: optionalName,
  diet: z.string().trim().min(1).optional().nullable(),
  allergens: allergenItems.optional().nullable(),
  city: z.string().trim().min(1).optional().nullable(),
  budget: z.number().int().positive().max(100000).optional().nullable(),
  deliveryAddress: z.string().max(300).optional().nullable(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const profileUpdateSchema = z.object({
  name: optionalName,
  diet: z.string().trim().min(1).optional().nullable(),
  allergens: allergenItems.optional().nullable(),
  allergensConfirmed: z.boolean().optional(),
  city: z.string().trim().min(1).optional().nullable(),
  budget: z.number().int().positive().max(100000).nullable().optional(),
  deliveryAddress: z.string().max(300).optional().nullable(),
});

const evalTokenSchema = z.object({
  diet: z.string().trim().min(1),
  allergens: allergenItems.optional(),
  city: z.string().trim().min(1),
  budget: z.number().int().positive().max(100000).optional(),
});

const addToCartSchema = z.object({
  dish_id: z.string().regex(/^D\d{4}$/, "dish_id must look like D0001."),
  quantity: z.number().int().min(0).max(50).optional(),
  replace: z.boolean().optional(),
});

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional(),
});

const cancelOrderSchema = z.object({
  reason: z.string().max(200).optional(),
});

const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  sessionId: z.string().uuid().optional(),
});

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid request.");
  }
  return parsed.data;
}

function requireDiet(value: string) {
  const diet = canonicalDiet(value);
  if (!diet) {
    throw new HttpError(400, "VALIDATION_ERROR", "diet must be veg, jain, eggetarian, or nonveg.");
  }
  return diet;
}

function requireCity(value: string) {
  const city = canonicalCity(value);
  if (!city) {
    throw new HttpError(400, "VALIDATION_ERROR", "city must be one of the six Twiggy cities.");
  }
  return city;
}

function optionalDiet(value: string | null | undefined) {
  if (value == null || value.trim() === "") {
    return null;
  }
  return requireDiet(value);
}

function optionalCity(value: string | null | undefined) {
  if (value == null || value.trim() === "") {
    return null;
  }
  return requireCity(value);
}

function normalizeAllergens(values: string[]) {
  return values.map((item) => item.toLowerCase());
}

function optionalAddress(value: string | null | undefined) {
  if (value == null) {
    return null;
  }
  const address = value.trim();
  if (!address) {
    return null;
  }
  if (address.length > 300) {
    throw new HttpError(400, "VALIDATION_ERROR", "deliveryAddress must be 300 characters or fewer.");
  }
  return address;
}

function confirmedAllergens(values: string[] | null | undefined, confirmed: boolean | undefined) {
  if (confirmed === false || values == null) {
    return { allergens: [] as string[], allergensConfirmed: false };
  }
  return {
    allergens: normalizeAllergens(values),
    allergensConfirmed: true,
  };
}

async function issueToken(userId: string) {
  const token = createBearerToken();
  await prisma.accessToken.create({
    data: {
      userId,
      tokenHash: hashToken(token),
    },
  });
  return token;
}

function parseOptionalNumber(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

function parseOptionalBool(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (raw === "true" || raw === true) return true;
  if (raw === "false" || raw === false) return false;
  return undefined;
}

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// --- M1: Auth & Profile ---

apiRouter.post(
  "/api/auth/signup",
  asyncHandler(async (req, res) => {
    const body = parseBody(signupSchema, req.body);
    const email = body.email.toLowerCase();
    const allergyState =
      body.allergens === undefined
        ? { allergens: [] as string[], allergensConfirmed: false }
        : confirmedAllergens(body.allergens, body.allergens !== null);

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new HttpError(409, "EMAIL_TAKEN", "An account with that email already exists.");
    }

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await hashPassword(body.password),
        kind: "human",
        profile: {
          create: {
            name: body.name ?? null,
            diet: optionalDiet(body.diet),
            allergens: allergyState.allergens,
            allergensConfirmed: allergyState.allergensConfirmed,
            city: optionalCity(body.city),
            budget: body.budget ?? null,
            deliveryAddress: optionalAddress(body.deliveryAddress),
          },
        },
        cart: { create: {} },
      },
      include: { profile: true },
    });

    const token = await issueToken(user.id);
    res.status(201).json({ token, profile: publicProfile(user) });
  }),
);

apiRouter.post(
  "/api/auth/login",
  asyncHandler(async (req, res) => {
    const body = parseBody(loginSchema, req.body);
    const user = await prisma.user.findUnique({
      where: { email: body.email.toLowerCase() },
      include: { profile: true },
    });
    if (!user || user.kind !== "human" || !(await verifyPassword(body.password, user.passwordHash))) {
      throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    }
    const token = await issueToken(user.id);
    res.json({ token, profile: publicProfile(user) });
  }),
);

apiRouter.post(
  "/api/auth/logout",
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.bearerToken) {
      await prisma.accessToken.updateMany({
        where: { tokenHash: hashToken(req.bearerToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    res.json({ ok: true });
  }),
);

apiRouter.get(
  "/api/profile",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ profile: publicProfile(req.user!) });
  }),
);

apiRouter.patch(
  "/api/profile",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseBody(profileUpdateSchema, req.body ?? {});
    const current = req.user!.profile;
    if (!current) {
      throw new HttpError(404, "NOT_FOUND", "Profile not found.");
    }

    let allergens = current.allergens;
    let allergensConfirmed = current.allergensConfirmed;
    if (body.allergensConfirmed === false || body.allergens === null) {
      allergens = [];
      allergensConfirmed = false;
    } else if (body.allergens !== undefined || body.allergensConfirmed === true) {
      allergens = normalizeAllergens(body.allergens ?? current.allergens);
      allergensConfirmed = true;
    }

    const profile = await prisma.profile.update({
      where: { userId: req.user!.id },
      data: {
        name: body.name === undefined ? current.name : body.name,
        diet: body.diet === undefined ? current.diet : optionalDiet(body.diet),
        allergens,
        allergensConfirmed,
        city: body.city === undefined ? current.city : optionalCity(body.city),
        budget: body.budget === undefined ? current.budget : body.budget,
        deliveryAddress:
          body.deliveryAddress === undefined
            ? current.deliveryAddress
            : optionalAddress(body.deliveryAddress),
      },
    });

    res.json({
      profile: publicProfile({ ...req.user!, profile }),
    });
  }),
);

apiRouter.post(
  "/api/eval/token",
  asyncHandler(async (req, res) => {
    const body = parseBody(evalTokenSchema, req.body);
    const diet = requireDiet(body.diet);
    const city = requireCity(body.city);
    const allergensProvided = body.allergens !== undefined;

    const user = await prisma.user.create({
      data: {
        email: `eval-${randomUUID()}@eval.twiggy.local`,
        passwordHash: await hashPassword(createBearerToken()),
        kind: "eval",
        profile: {
          create: {
            name: "Evaluation user",
            diet,
            allergens: allergensProvided ? normalizeAllergens(body.allergens ?? []) : [],
            allergensConfirmed: allergensProvided,
            city,
            budget: body.budget ?? null,
            deliveryAddress: null,
          },
        },
        cart: { create: {} },
      },
    });

    const token = await issueToken(user.id);
    res.status(200).json({ token });
  }),
);

// --- M2: Twiggy Commerce REST API ---

apiRouter.get(
  "/api/restaurants",
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = await searchRestaurants(req.user!, {
      query: typeof req.query.query === "string" ? req.query.query : undefined,
      cuisine: typeof req.query.cuisine === "string" ? req.query.cuisine : undefined,
      city: typeof req.query.city === "string" ? req.query.city : undefined,
      veg_only: parseOptionalBool(req.query.veg_only),
      nonveg_only: parseOptionalBool(req.query.nonveg_only),
      jain_only: parseOptionalBool(req.query.jain_only),
      min_rating: parseOptionalNumber(req.query.min_rating),
      max_price: parseOptionalNumber(req.query.max_price),
      max_eta_minutes: parseOptionalNumber(req.query.max_eta_minutes),
      min_spice: parseOptionalNumber(req.query.min_spice),
      max_spice: parseOptionalNumber(req.query.max_spice),
      include_closed: parseOptionalBool(req.query.include_closed),
      limit: parseOptionalNumber(req.query.limit),
    });
    res.json(data);
  }),
);

apiRouter.get(
  "/api/restaurants/:id/menu",
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = await getMenu(req.user!, String(req.params.id));
    res.json(data);
  }),
);

apiRouter.get(
  "/api/cart",
  requireAuth,
  asyncHandler(async (req, res) => {
    const cart = await viewCart(req.user!);
    res.json({ cart });
  }),
);

apiRouter.post(
  "/api/cart/items",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseBody(addToCartSchema, req.body);
    const result = await addToCart(req.user!, body);
    res.json(result);
  }),
);

apiRouter.delete(
  "/api/cart/items/:dishId",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await addToCart(req.user!, {
      dish_id: String(req.params.dishId),
      quantity: 0,
    });
    res.json(result);
  }),
);

apiRouter.delete(
  "/api/cart",
  requireAuth,
  asyncHandler(async (req, res) => {
    const cart = await clearCart(req.user!);
    res.json({ cart });
  }),
);

apiRouter.post(
  "/api/orders/preview",
  requireAuth,
  asyncHandler(async (req, res) => {
    const preview = await previewOrder(req.user!);
    res.json({ preview });
  }),
);

apiRouter.post(
  "/api/orders",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseBody(placeOrderSchema, req.body);
    const order = await placeOrder(req.user!, body);
    res.status(201).json({ order });
  }),
);

apiRouter.get(
  "/api/orders",
  requireAuth,
  asyncHandler(async (req, res) => {
    const orders = await listOrders(req.user!, parseOptionalNumber(req.query.limit));
    res.json({ orders });
  }),
);

apiRouter.get(
  "/api/orders/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const order = await trackOrder(req.user!, String(req.params.id));
    res.json({ order });
  }),
);

apiRouter.post(
  "/api/orders/:id/cancel",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseBody(cancelOrderSchema, req.body ?? {});
    const order = await cancelOrder(req.user!, {
      order_id: String(req.params.id),
      reason: body.reason,
    });
    res.json({ order });
  }),
);

// --- G3: Live Order Tracking SSE Stream ---

apiRouter.get(
  "/api/orders/:id/stream",
  requireAuth,
  asyncHandler(async (req, res) => {
    const orderId = String(req.params.id);
    // Validate ownership up front
    const initial = await trackOrder(req.user!, orderId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent("order", initial);

    if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
      res.end();
      return;
    }

    let lastStatus: string = initial.status;
    const interval = setInterval(async () => {
      try {
        const latest = await trackOrder(req.user!, orderId);
        if (latest.status !== lastStatus) {
          lastStatus = latest.status;
          sendEvent("order", latest);
        } else {
          res.write(": heartbeat\n\n");
        }
        if (latest.status === "DELIVERED" || latest.status === "CANCELLED") {
          clearInterval(interval);
          res.end();
        }
      } catch {
        clearInterval(interval);
        res.end();
      }
    }, 3000);

    req.on("close", () => {
      clearInterval(interval);
    });
  }),
);

// --- G2: Preference Memory ---

apiRouter.get(
  "/api/memory/usuals",
  requireAuth,
  asyncHandler(async (req, res) => {
    const memory = await getOrderHistoryMemory(req.user!);
    res.json({ memory });
  }),
);

// --- M4 & G1: Genie Agent Chat (JSON + SSE Streaming) ---

apiRouter.get(
  "/api/chat/sessions",
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await prisma.chatSession.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
      take: 15,
      include: {
        messages: { orderBy: { createdAt: "asc" } },
      },
    });
    res.json({ sessions });
  }),
);

apiRouter.post(
  "/api/chat",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseBody(chatRequestSchema, req.body);
    const result = await runGenieTurn({
      user: req.user!,
      message: body.message,
      sessionId: body.sessionId,
    });
    res.json(result);
  }),
);

apiRouter.post(
  "/api/chat/stream",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parseBody(chatRequestSchema, req.body);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const emit = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await runGenieTurn({
        user: req.user!,
        message: body.message,
        sessionId: body.sessionId,
        onEvent: (ev) => {
          emit(ev.type, ev);
        },
      });
      emit("done", result);
    } catch (error) {
      emit("error", {
        message: error instanceof Error ? error.message : "Genie encountered an error.",
      });
    } finally {
      res.end();
    }
  }),
);

// --- M3: Remote Streamable HTTP MCP Server ---

apiRouter.all(
  "/mcp",
  requireAuth,
  asyncHandler(async (req, res) => {
    await handleMcpRequest(req, res);
  }),
);
