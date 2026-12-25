import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db.js";
import { seedCatalog } from "../src/seed.js";
import { parseMcpResponse, resetDatabase } from "./helpers.js";

const app = createApp();

const signupBody = {
  email: "asha@example.com",
  password: "correct-horse",
  name: "Asha Rao",
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  budget: 500,
  deliveryAddress: "12 Church Street, Bengaluru",
};

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("health", () => {
  it("returns ok without requiring auth", async () => {
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
});

describe("dataset seed", () => {
  it("loads 120 restaurants and 3000 dishes with original IDs", async () => {
    expect(await prisma.restaurant.count()).toBe(120);
    expect(await prisma.dish.count()).toBe(3000);

    const restaurant = await prisma.restaurant.findUnique({ where: { id: "R001" } });
    const dish = await prisma.dish.findUnique({ where: { id: "D0001" } });
    expect(restaurant?.name).toBe("Chaat Hub 1");
    expect(restaurant?.city).toBe("Bengaluru");
    expect(dish?.name).toBe("Mysore Masala Dosa");
    expect(dish?.price).toBe(343);
    expect(dish?.restaurantId).toBe("R001");
    expect(await prisma.restaurant.findUnique({ where: { id: "R120" } })).not.toBeNull();
    expect(await prisma.dish.findUnique({ where: { id: "D3000" } })).not.toBeNull();
  });

  it("is idempotent and preserves original IDs on a second run", async () => {
    const first = await seedCatalog();
    const second = await seedCatalog();
    expect(first).toEqual({ restaurantCount: 120, dishCount: 3000 });
    expect(second).toEqual({ restaurantCount: 120, dishCount: 3000 });
    const dish = await prisma.dish.findUnique({ where: { id: "D0001" } });
    expect(dish?.price).toBe(343);
  });
});

describe("signup, login, and profile", () => {
  it("creates an account from email and password alone", async () => {
    const response = await request(app).post("/api/auth/signup").send({
      email: "minimal@example.com",
      password: "correct-horse",
    });
    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.profile.email).toBe("minimal@example.com");
    expect(response.body.profile.name).toBeNull();
    expect(response.body.profile.diet).toBeNull();
    expect(response.body.profile.city).toBeNull();
    expect(response.body.profile.deliveryAddress).toBeNull();
    expect(response.body.profile.allergens).toBeNull();
    expect(response.body.profile.allergensConfirmed).toBe(false);
  });

  it("creates an account and returns a bearer token", async () => {
    const response = await request(app).post("/api/auth/signup").send(signupBody);
    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.profile.email).toBe("asha@example.com");
    expect(response.body.profile.diet).toBe("veg");
    expect(response.body.profile.allergens).toEqual(["peanut"]);
    expect(response.body.profile.allergensConfirmed).toBe(true);
    expect(response.body.profile.deliveryAddress).toBe("12 Church Street, Bengaluru");
  });

  it("rejects a duplicate email", async () => {
    const response = await request(app).post("/api/auth/signup").send(signupBody);
    expect(response.status).toBe(409);
  });

  it("logs in with the same credentials", async () => {
    const response = await request(app).post("/api/auth/login").send({
      email: "asha@example.com",
      password: "correct-horse",
    });
    expect(response.status).toBe(200);
    expect(response.body.token).toEqual(expect.any(String));
  });

  it("rejects a wrong password", async () => {
    const response = await request(app).post("/api/auth/login").send({
      email: "asha@example.com",
      password: "wrong-password",
    });
    expect(response.status).toBe(401);
  });

  it("returns and updates the authenticated profile", async () => {
    const login = await request(app).post("/api/auth/login").send({
      email: "asha@example.com",
      password: "correct-horse",
    });
    const token = login.body.token as string;

    const profile = await request(app).get("/api/profile").set("Authorization", `Bearer ${token}`);
    expect(profile.status).toBe(200);
    expect(profile.body.profile.city).toBe("Bengaluru");

    const updated = await request(app)
      .patch("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ city: "Pune", budget: 400, deliveryAddress: "88 FC Road, Pune" });
    expect(updated.status).toBe(200);
    expect(updated.body.profile.city).toBe("Pune");
    expect(updated.body.profile.budget).toBe(400);
    expect(updated.body.profile.deliveryAddress).toBe("88 FC Road, Pune");
  });

  it("lets a human leave the delivery address unset until it is needed", async () => {
    const login = await request(app).post("/api/auth/login").send({
      email: "minimal@example.com",
      password: "correct-horse",
    });
    const response = await request(app)
      .patch("/api/profile")
      .set("Authorization", `Bearer ${login.body.token}`)
      .send({ deliveryAddress: "   " });
    expect(response.status).toBe(200);
    expect(response.body.profile.deliveryAddress).toBeNull();
  });

  it("does not treat unconfirmed allergies as no allergies", async () => {
    const login = await request(app).post("/api/auth/login").send({
      email: "minimal@example.com",
      password: "correct-horse",
    });
    const token = login.body.token as string;

    const untouched = await request(app).get("/api/profile").set("Authorization", `Bearer ${token}`);
    expect(untouched.body.profile.allergens).toBeNull();
    expect(untouched.body.profile.allergensConfirmed).toBe(false);

    const confirmedNone = await request(app)
      .patch("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ allergens: [], allergensConfirmed: true });
    expect(confirmedNone.status).toBe(200);
    expect(confirmedNone.body.profile.allergens).toEqual([]);
    expect(confirmedNone.body.profile.allergensConfirmed).toBe(true);

    const unknownAgain = await request(app)
      .patch("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ allergensConfirmed: false });
    expect(unknownAgain.body.profile.allergens).toBeNull();
    expect(unknownAgain.body.profile.allergensConfirmed).toBe(false);
  });
});

describe("evaluation tokens and isolation", () => {
  it("creates a fresh isolated user for every eval token request", async () => {
    const payload = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
    const first = await request(app).post("/api/eval/token").send(payload);
    const second = await request(app).post("/api/eval/token").send(payload);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(Object.keys(first.body)).toEqual(["token"]);
    expect(first.body.token).not.toBe(second.body.token);

    const firstProfile = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${first.body.token}`);
    const secondProfile = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${second.body.token}`);

    expect(firstProfile.body.profile.id).not.toBe(secondProfile.body.profile.id);
    expect(firstProfile.body.profile.kind).toBe("eval");
    expect(firstProfile.body.profile.diet).toBe("veg");
    expect(firstProfile.body.profile.allergens).toEqual(["peanut"]);
    expect(firstProfile.body.profile.allergensConfirmed).toBe(true);
    expect(firstProfile.body.profile.city).toBe("Bengaluru");
    expect(firstProfile.body.profile.budget).toBe(500);
    expect(firstProfile.body.profile.deliveryAddress).toBeNull();

    const firstCart = await prisma.cart.findUnique({ where: { userId: firstProfile.body.profile.id } });
    const secondCart = await prisma.cart.findUnique({ where: { userId: secondProfile.body.profile.id } });
    expect(firstCart?.id).toBeTruthy();
    expect(secondCart?.id).toBeTruthy();
    expect(firstCart?.id).not.toBe(secondCart?.id);
  });

  it("keeps profile reads scoped to the bearer token", async () => {
    const userA = await request(app).post("/api/eval/token").send({
      diet: "jain",
      allergens: [],
      city: "Mumbai",
    });
    const userB = await request(app).post("/api/eval/token").send({
      diet: "nonveg",
      allergens: ["shellfish"],
      city: "Chennai",
      budget: 700,
    });

    await request(app)
      .patch("/api/profile")
      .set("Authorization", `Bearer ${userA.body.token}`)
      .send({ name: "Eval A" });

    const profileB = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${userB.body.token}`);
    expect(profileB.body.profile.name).toBe("Evaluation user");
    expect(profileB.body.profile.diet).toBe("nonveg");
    expect(profileB.body.profile.city).toBe("Chennai");
  });

  it("keeps omitted evaluation allergens unknown instead of assuming none", async () => {
    const omitted = await request(app).post("/api/eval/token").send({
      diet: "veg",
      city: "Bengaluru",
    });
    const explicitNone = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    const omittedProfile = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${omitted.body.token}`);
    const noneProfile = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${explicitNone.body.token}`);

    expect(omittedProfile.body.profile.allergens).toBeNull();
    expect(omittedProfile.body.profile.allergensConfirmed).toBe(false);
    expect(noneProfile.body.profile.allergens).toEqual([]);
    expect(noneProfile.body.profile.allergensConfirmed).toBe(true);
  });
});

describe("authorization", () => {
  it("rejects profile access without a token", async () => {
    const response = await request(app).get("/api/profile");
    expect(response.status).toBe(401);
  });

  it("rejects profile access with an invalid token", async () => {
    const response = await request(app).get("/api/profile").set("Authorization", "Bearer not-a-real-token");
    expect(response.status).toBe(401);
  });

  it("rejects cross-site writes when Sec-Fetch-Site is present", async () => {
    const response = await request(app)
      .post("/api/auth/login")
      .set("Sec-Fetch-Site", "cross-site")
      .send({ email: "asha@example.com", password: "correct-horse" });
    expect(response.status).toBe(403);
  });

  it("rejects MCP requests without a token", async () => {
    const response = await request(app)
      .post("/mcp")
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "gate-a-test", version: "0.0.1" },
        },
      });
    expect(response.status).toBe(401);
  });
});

describe("MCP protocol", () => {
  it("initializes and lists tools for a valid bearer token", async () => {
    const issued = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const token = issued.body.token as string;

    const initialize = await request(app)
      .post("/mcp")
      .set("Authorization", `Bearer ${token}`)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "gate-a-test", version: "0.0.1" },
        },
      });

    expect(initialize.status).toBe(200);
    const initialized = parseMcpResponse(initialize);
    expect(initialized.result).toBeTruthy();

    const listed = await request(app)
      .post("/mcp")
      .set("Authorization", `Bearer ${token}`)
      .set("Accept", "application/json, text/event-stream")
      .send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      });

    expect(listed.status).toBe(200);
    const toolsPayload = parseMcpResponse(listed);
    const tools = (toolsPayload.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name);
    expect(tools.sort()).toEqual(
      [
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ].sort(),
    );
  });
});
