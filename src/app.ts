import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import type { Telegram } from "telegraf";
import { logger } from "./utils/logger.js";
import healthRouter from "./routes/health.js";
import { createWebhookRouter } from "./routes/webhook.js";

export function createApp(telegram: Telegram): Express {
  const app: Express = express();

  // Logging
  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
        },
        res(res) {
          return { statusCode: res.statusCode };
        },
      },
    }),
  );

  app.use(cors());

  // Webhook needs raw body for signature verification — register BEFORE json parser
  app.use(
    "/api/webhook",
    express.raw({ type: "application/json" }),
    createWebhookRouter(telegram),
  );

  // JSON parsing for all other routes
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use("/api", healthRouter);

  return app;
}
