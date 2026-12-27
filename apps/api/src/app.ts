import cors from "cors";
import express from "express";
import { config } from "./config.js";
import { HttpError, rejectCrossSiteWrites, sendError } from "./http.js";
import { apiRouter } from "./routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  const allowedOrigins = Array.from(
    new Set(
      [
        ...config.webOrigin.split(",").map((origin) => origin.trim()),
        "http://localhost:43123",
        "http://127.0.0.1:43123",
        "https://twiggy-genie-ivory-eight.vercel.app",
      ].filter(Boolean),
    ),
  );
  app.use(
    cors({
      origin: allowedOrigins,
      allowedHeaders: ["Content-Type", "Authorization", "Accept", "mcp-session-id", "mcp-protocol-version"],
      exposedHeaders: ["mcp-session-id"],
    }),
  );
  app.use(express.json({ limit: "64kb" }));
  app.use(rejectCrossSiteWrites);
  app.use(apiRouter);
  app.use((_req, res) => {
    sendError(res, 404, "NOT_FOUND", "No such route.");
  });
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof HttpError) {
      sendError(res, error.status, error.code, error.message);
      return;
    }
    console.error(error);
    sendError(res, 500, "INTERNAL_ERROR", "Unexpected server error.");
  });
  return app;
}
