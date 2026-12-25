import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "./db.js";
import { createBearerToken, hashPassword, hashToken, verifyPassword } from "./crypto.js";
import { canonicalCity, canonicalDiet } from "./constants.js";
import { publicProfile, requireAuth } from "./auth.js";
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

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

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

apiRouter.all(
  "/mcp",
  requireAuth,
  asyncHandler(async (req, res) => {
    await handleMcpRequest(req, res);
  }),
);
