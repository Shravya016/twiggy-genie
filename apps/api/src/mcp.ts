import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthUser } from "./auth.js";

const pending = {
  content: [
    {
      type: "text" as const,
      text: JSON.stringify({
        error: {
          code: "NOT_IMPLEMENTED",
          message: "Commerce tools are registered for discovery in Gate A and will execute in Gate B.",
        },
      }),
    },
  ],
  isError: true,
};

function createServer(user: AuthUser) {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "0.1.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      description: "Search restaurants using catalogue filters. Execution lands in Gate B.",
      inputSchema: {
        query: z.string().optional(),
        cuisine: z.string().optional(),
        city: z.string().optional(),
        veg_only: z.boolean().optional(),
        min_rating: z.number().optional(),
        max_price: z.number().int().positive().optional(),
        limit: z.number().int().positive().max(50).optional(),
      },
    },
    async () => pending,
  );

  server.registerTool(
    "get_menu",
    {
      description: "Return a restaurant menu by original restaurant ID. Execution lands in Gate B.",
      inputSchema: {
        restaurant_id: z.string().regex(/^R\d{3}$/),
      },
    },
    async () => pending,
  );

  server.registerTool(
    "add_to_cart",
    {
      description: "Add a dish to the authenticated user's cart. Execution lands in Gate B.",
      inputSchema: {
        dish_id: z.string().regex(/^D\d{4}$/),
        quantity: z.number().int().positive().max(20).optional(),
      },
    },
    async () => pending,
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the authenticated user's cart. Execution lands in Gate B.",
      inputSchema: {},
    },
    async () => pending,
  );

  server.registerTool(
    "preview_order",
    {
      description: "Preview the current cart and issue a confirmation id. Execution lands in Gate B.",
      inputSchema: {},
    },
    async () => pending,
  );

  server.registerTool(
    "place_order",
    {
      description: "Place an order using a confirmation id. Execution lands in Gate B.",
      inputSchema: {
        confirmation_id: z.string().min(1),
      },
    },
    async () => pending,
  );

  server.registerTool(
    "track_order",
    {
      description: "Track an order that belongs to the authenticated user. Execution lands in Gate B.",
      inputSchema: {
        order_id: z.string().optional(),
      },
    },
    async () => pending,
  );

  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an eligible order. Execution lands in Gate B.",
      inputSchema: {
        order_id: z.string().min(1),
        reason: z.string().max(200).optional(),
      },
    },
    async () => pending,
  );

  void user;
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
