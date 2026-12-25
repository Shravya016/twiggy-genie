import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "./db.js";
import { createBearerToken, hashPassword, hashToken, verifyPassword } from "./crypto.js";
import { canonicalCity, canonicalDiet } from "./constants.js";
import { publicProfile, requireAuth } from "./auth.js";
import { asyncHandler, HttpError } from "./http.js";
import { handleMcpRequest } from "./mcp.js";

const allergenList = z.array(z.string().trim().min(1).max(40)).max(20).default([]);

const signupSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(72),
  name: z.string().trim().min(1).max(80),
  diet: z.string().trim().min(1),
  allergens: allergenList,
  city: z.string().trim().min(1),
  budget: z.number().int().positive().max(100000).optional().nullable(),
  deliveryAddress: z.string().max(300),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  diet: z.string().trim().min(1).optional(),
  allergens: allergenList.optional(),
  city: z.string().trim().min(1).optional(),
  budget: z.number().int().positive().max(100000).nullable().optional(),
  deliveryAddress: z.string().max(300).optional(),
});

const evalTokenSchema = z.object({
  diet: z.string().trim().min(1),
  allergens: allergenList.optional(),
  city: z.string().trim().min(1),
  budget: z.number().int().positive().max(100000).optional(),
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

function requireAddress(value: string) {
  const address = value.trim();
  if (!address) {
    throw new HttpError(400, "VALIDATION_ERROR", "deliveryAddress is required.");
  }
  if (address.length > 300) {
    throw new HttpError(400, "VALIDATION_ERROR", "deliveryAddress must be 300 characters or fewer.");
  }
  return address;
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

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

apiRouter.post(
  "/api/auth/signup",
  asyncHandler(async (req, res) => {
    const body = parseBody(signupSchema, req.body);
    const diet = requireDiet(body.diet);
    const city = requireCity(body.city);
    const deliveryAddress = requireAddress(body.deliveryAddress);
    const email = body.email.toLowerCase();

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
            name: body.name,
            diet,
            allergens: (body.allergens ?? []).map((item) => item.toLowerCase()),
            city,
            budget: body.budget ?? null,
            deliveryAddress,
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

    const nextAddress =
      body.deliveryAddress === undefined ? current.deliveryAddress : body.deliveryAddress;
    if (req.user!.kind === "human") {
      if (nextAddress == null || nextAddress.trim().length === 0) {
        throw new HttpError(400, "VALIDATION_ERROR", "deliveryAddress cannot be cleared.");
      }
      if (nextAddress.trim().length > 300) {
        throw new HttpError(400, "VALIDATION_ERROR", "deliveryAddress must be 300 characters or fewer.");
      }
    }

    const profile = await prisma.profile.update({
      where: { userId: req.user!.id },
      data: {
        name: body.name ?? current.name,
        diet: body.diet ? requireDiet(body.diet) : current.diet,
        allergens: body.allergens ? body.allergens.map((item) => item.toLowerCase()) : current.allergens,
        city: body.city ? requireCity(body.city) : current.city,
        budget: body.budget === undefined ? current.budget : body.budget,
        deliveryAddress:
          body.deliveryAddress === undefined
            ? current.deliveryAddress
            : req.user!.kind === "human"
              ? nextAddress!.trim()
              : nextAddress?.trim() || null,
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
    const allergens = (body.allergens ?? []).map((item) => item.toLowerCase());

    const user = await prisma.user.create({
      data: {
        email: `eval-${randomUUID()}@eval.twiggy.local`,
        passwordHash: await hashPassword(createBearerToken()),
        kind: "eval",
        profile: {
          create: {
            name: "Evaluation user",
            diet,
            allergens,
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

apiRouter.all(
  "/mcp",
  requireAuth,
  asyncHandler(async (req, res) => {
    await handleMcpRequest(req, res);
  }),
);
