import type { NextFunction, Request, Response } from "express";
import type { Diet, Profile, User, UserKind } from "@prisma/client";
import { prisma } from "./db.js";
import { hashToken } from "./crypto.js";
import { sendError } from "./http.js";

export type AuthUser = User & { profile: Profile | null };

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      bearerToken?: string;
    }
  }
}

export function readBearerToken(req: Request): string | null {
  const header = req.header("authorization");
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) {
    return null;
  }
  return token.trim();
}

export async function findUserByToken(token: string): Promise<AuthUser | null> {
  const record = await prisma.accessToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { profile: true } } },
  });
  if (!record || record.revokedAt) {
    return null;
  }
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return record.user;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    sendError(res, 401, "UNAUTHORIZED", "A valid bearer token is required.");
    return;
  }
  const user = await findUserByToken(token);
  if (!user) {
    sendError(res, 401, "UNAUTHORIZED", "A valid bearer token is required.");
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}

export function publicProfile(user: AuthUser) {
  const profile = user.profile;
  return {
    id: user.id,
    email: user.kind === "eval" ? null : user.email,
    kind: user.kind as UserKind,
    name: profile?.name ?? null,
    diet: (profile?.diet ?? null) as Diet | null,
    allergens: profile?.allergensConfirmed ? profile.allergens : null,
    allergensConfirmed: profile?.allergensConfirmed ?? false,
    city: profile?.city ?? null,
    budget: profile?.budget ?? null,
    deliveryAddress: profile?.deliveryAddress ?? null,
  };
}
