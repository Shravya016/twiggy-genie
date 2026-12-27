import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthUser } from "./auth.js";
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "./commerce.js";
import { HttpError } from "./http.js";

function okResult(payload: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload),
      },
    ],
  };
}

function errorResult(error: unknown) {
  if (error instanceof HttpError) {
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            error: {
              code: error.code,
              message: error.message,
            },
          }),
        },
      ],
      isError: true,
    };
  }
  const message = error instanceof Error ? error.message : "Unexpected tool error.";
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: {
            code: "INTERNAL_ERROR",
            message,
          },
        }),
      },
    ],
    isError: true,
  };
}

async function runTool(fn: () => Promise<unknown>) {
  try {
    return okResult(await fn());
  } catch (error) {
    return errorResult(error);
  }
}

export const MCP_TOOL_DEFINITIONS = [
  {
    name: "search_restaurants",
    description:
      "Search open Twiggy restaurants and matching safe dishes using cuisine, city, diet, price, spice, rating, and delivery ETA filters. Use this for find/show/browse requests. Do not add to the cart unless the user asked to order or add.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Dish, restaurant name, or keyword query." },
        cuisine: { type: "string", description: "Cuisine filter (e.g., South Indian, Biryani, Chinese, Desserts, North Indian, Healthy, Seafood, Street Food)." },
        city: { type: "string", description: "City name (defaults to user profile city)." },
        veg_only: { type: "boolean", description: "Only return vegetarian dishes." },
        nonveg_only: { type: "boolean", description: "Only return egg and non-vegetarian dishes." },
        jain_only: { type: "boolean", description: "Only return Jain-friendly vegetarian dishes." },
        min_rating: { type: "number", description: "Minimum restaurant rating (0 to 5)." },
        max_price: { type: "integer", description: "Maximum dish price in INR." },
        max_eta_minutes: { type: "integer", description: "Maximum estimated delivery time in minutes (prep + travel)." },
        min_spice: { type: "integer", description: "Minimum spice level (1 to 5)." },
        max_spice: { type: "integer", description: "Maximum spice level (1 to 5)." },
        include_closed: { type: "boolean", description: "Include closed restaurants in results (default false)." },
        limit: { type: "integer", description: "Max restaurants to return (1 to 50)." },
      },
    },
  },
  {
    name: "get_menu",
    description:
      "Return the menu for a restaurant by original restaurant ID (R001-R120), including per-dish ETA and safety flags for the authenticated user.",
    parameters: {
      type: "object",
      properties: {
        restaurant_id: { type: "string", description: "Original restaurant ID like R001." },
      },
      required: ["restaurant_id"],
    },
  },
  {
    name: "add_to_cart",
    description:
      "Add, update, or remove (quantity=0) a dish in the authenticated user's cart. Enforces diet, confirmed allergens, and open-restaurant guardrails in code. Unknown allergies block adds.",
    parameters: {
      type: "object",
      properties: {
        dish_id: { type: "string", description: "Original dish ID like D0001." },
        quantity: { type: "integer", description: "Quantity to add (or set if replace=true). Pass 0 to remove the dish." },
        replace: { type: "boolean", description: "If true, sets exact quantity instead of incrementing." },
      },
      required: ["dish_id"],
    },
  },
  {
    name: "view_cart",
    description: "View the authenticated user's current cart, subtotal, total, ETA, and guardrail flags.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "preview_order",
    description:
      "Validate the user's cart and issue a short-lived, cart-hashed confirmation_id required by place_order. Also flags orders above ₹2,000.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "place_order",
    description:
      "Place an order using an unexpired confirmation_id from preview_order. Never call before the user explicitly confirms the preview. Orders above ₹2,000 require confirm_high_value=true after explicit secondary confirmation.",
    parameters: {
      type: "object",
      properties: {
        confirmation_id: { type: "string", description: "The confirmation_id returned by preview_order." },
        confirm_high_value: {
          type: "boolean",
          description: "Must be true only after the user explicitly confirms an order over ₹2,000.",
        },
      },
      required: ["confirmation_id"],
    },
  },
  {
    name: "track_order",
    description:
      "Track the live simulated status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED) of an order belonging to the authenticated user.",
    parameters: {
      type: "object",
      properties: {
        order_id: { type: "string", description: "Optional order ID. Omit to track the most recent order." },
      },
    },
  },
  {
    name: "cancel_order",
    description: "Cancel an eligible order (PLACED or ACCEPTED) belonging to the authenticated user.",
    parameters: {
      type: "object",
      properties: {
        order_id: { type: "string", description: "Order ID to cancel." },
        reason: { type: "string", description: "Optional cancellation reason." },
      },
      required: ["order_id"],
    },
  },
] as const;

export type McpToolName = (typeof MCP_TOOL_DEFINITIONS)[number]["name"];

export async function executeMcpTool(
  user: AuthUser,
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; data: unknown }> {
  try {
    let data: unknown;
    switch (name) {
      case "search_restaurants":
        data = await searchRestaurants(user, args);
        break;
      case "get_menu":
        data = await getMenu(user, String(args.restaurant_id ?? ""));
        break;
      case "add_to_cart":
        data = await addToCart(user, {
          dish_id: String(args.dish_id ?? ""),
          quantity: args.quantity !== undefined ? Number(args.quantity) : undefined,
          replace: args.replace !== undefined ? Boolean(args.replace) : undefined,
        });
        break;
      case "view_cart":
        data = await viewCart(user);
        break;
      case "preview_order":
        data = await previewOrder(user);
        break;
      case "place_order":
        data = await placeOrder(user, {
          confirmation_id: String(args.confirmation_id ?? ""),
          confirm_high_value: Boolean(args.confirm_high_value),
        });
        break;
      case "track_order":
        data = await trackOrder(
          user,
          args.order_id ? String(args.order_id) : undefined,
        );
        break;
      case "cancel_order":
        data = await cancelOrder(user, {
          order_id: String(args.order_id ?? ""),
          reason: args.reason ? String(args.reason) : undefined,
        });
        break;
      default:
        throw new HttpError(400, "UNKNOWN_TOOL", `Unknown MCP tool: ${name}`);
    }
    return { ok: true, data };
  } catch (error) {
    if (error instanceof HttpError) {
      return { ok: false, data: { error: { code: error.code, message: error.message } } };
    }
    return {
      ok: false,
      data: {
        error: {
          code: "INTERNAL_ERROR",
          message: error instanceof Error ? error.message : "Unexpected tool error.",
        },
      },
    };
  }
}

function createServer(user: AuthUser) {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search open Twiggy restaurants using cuisine, city, diet, price, spice, rating, and delivery ETA filters.",
      inputSchema: {
        query: z.string().optional(),
        cuisine: z.string().optional(),
        city: z.string().optional(),
        veg_only: z.boolean().optional(),
        nonveg_only: z.boolean().optional(),
        jain_only: z.boolean().optional(),
        min_rating: z.number().min(0).max(5).optional(),
        max_price: z.number().int().positive().optional(),
        max_eta_minutes: z.number().int().positive().optional(),
        min_spice: z.number().int().min(1).max(5).optional(),
        max_spice: z.number().int().min(1).max(5).optional(),
        include_closed: z.boolean().optional(),
        limit: z.number().int().positive().max(50).optional(),
      },
    },
    async (args) => runTool(() => searchRestaurants(user, args)),
  );

  server.registerTool(
    "get_menu",
    {
      description: "Return a restaurant menu by original restaurant ID (R001-R120) with ETA and safety flags.",
      inputSchema: {
        restaurant_id: z.string().regex(/^R\d{3}$/),
      },
    },
    async ({ restaurant_id }) => runTool(() => getMenu(user, restaurant_id)),
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add, update, or remove (quantity=0) a dish in the authenticated user's cart with code-level diet, allergen, and open-restaurant guardrails.",
      inputSchema: {
        dish_id: z.string().regex(/^D\d{4}$/),
        quantity: z.number().int().min(0).max(50).optional(),
        replace: z.boolean().optional(),
      },
    },
    async (args) => runTool(() => addToCart(user, args)),
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the authenticated user's cart, totals, ETA, and budget/high-value flags.",
      inputSchema: {},
    },
    async () => runTool(() => viewCart(user)),
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Validate the cart and issue a short-lived, cart-hashed confirmation_id required by place_order.",
      inputSchema: {},
    },
    async () => runTool(() => previewOrder(user)),
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using an unexpired confirmation_id from preview_order. Orders above ₹2,000 require confirm_high_value: true.",
      inputSchema: {
        confirmation_id: z.string().min(1),
        confirm_high_value: z.boolean().optional(),
      },
    },
    async (args) => runTool(() => placeOrder(user, args)),
  );

  server.registerTool(
    "track_order",
    {
      description: "Track an order belonging to the authenticated user through its simulated lifecycle.",
      inputSchema: {
        order_id: z.string().optional(),
      },
    },
    async ({ order_id }) => runTool(() => trackOrder(user, order_id)),
  );

  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an eligible order (PLACED or ACCEPTED) belonging to the authenticated user.",
      inputSchema: {
        order_id: z.string().min(1),
        reason: z.string().max(200).optional(),
      },
    },
    async (args) => runTool(() => cancelOrder(user, args)),
  );

  return server;
}

export async function handleMcpRequest(req: Request, res: Response) {
  if (!req.user) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "A valid bearer token is required." } });
    return;
  }

  const server = createServer(req.user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
