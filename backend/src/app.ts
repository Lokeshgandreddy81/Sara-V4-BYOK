import express, { type Express } from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { requestIdMiddleware } from "./platform/http/middleware/requestId.js";
import { requestLogger } from "./platform/http/middleware/requestLogger.js";
import { errorHandler } from "./platform/http/middleware/errorHandler.js";
import { serverlessTelemetryFlushMiddleware } from "./platform/observability/serverlessFlush.js";
import { healthRouter } from "./platform/health/http/health.routes.js";
import { analyticsRouter } from "./domains/receipts/http/analytics.routes.js";
import { pdfRouter } from "./domains/documents/http/pdf.routes.js";
import { chatRouter } from "./domains/chat/http/chat.routes.js";
import { profileRouter } from "./domains/profile/http/profile.routes.js";
import { benchmarksRouter } from "./domains/benchmarks/http/benchmarks.routes.js";
import {
  attachFeedbackUser,
  attachOptionalSupabaseUser,
  requireSupabaseUser,
} from "./platform/auth/supabaseAuth.js";
import { conversationRouter } from "./domains/conversations/http/conversation.routes.js";
import { createArtifactHandlers } from "./domains/artifacts/http/artifact.controller.js";
import { createArtifactRouter } from "./domains/artifacts/http/artifact.routes.js";
import { ArtifactRepository } from "./domains/artifacts/repositories/artifactRepository.js";
import { getDatabaseClient, getDatabaseDriverName } from "./platform/database/databaseClient.js";
import { credentialRouter } from "./domains/credentials/http/credential.routes.js";
import {
  CLIENT_METADATA_PATH,
  connectorRouter,
  getOAuthClientMetadata,
  pluginRouter,
} from "./domains/credentials/http/connector.routes.js";
import { projectRouter } from "./domains/projects/http/project.routes.js";
import { scheduledTaskRouter } from "./domains/scheduled/http/scheduledTask.routes.js";
import { skillRouter } from "./domains/skills/http/skill.routes.js";
import { feedbackRouter } from "./domains/feedback/http/feedback.routes.js";
import { cronRouter } from "./platform/cron/cron.routes.js";
import { privacyRouter } from "./platform/privacy/privacy.routes.js";
import { seedBuiltinSkills } from "./domains/skills/application/seedBuiltinSkills.js";
import { uploadRouter } from "./platform/storage/upload.routes.js";
import { asyncHandler } from "./platform/http/middleware/asyncHandler.js";
import { providerPiiScope } from "./composition/providerPiiScope.js";
import { assertSafeEnvironment } from "./platform/auth/identity.js";
import { assertProductionConfig } from "./platform/config/startupCheck.js";
import {
  setDefaultDaemonScheduleDirectory,
  setDefaultDaemonSchedulePersister,
} from "./domains/chat/application/subagentScheduleTools.js";
import {
  createDaemonScheduleDirectory,
  createDaemonSchedulePersister,
} from "./composition/daemonSchedulePersister.js";

export function createApp(): Express {
  assertSafeEnvironment();
  assertProductionConfig();
  setDefaultDaemonSchedulePersister(createDaemonSchedulePersister());
  setDefaultDaemonScheduleDirectory(createDaemonScheduleDirectory());
  const app = express();
  app.disable("x-powered-by");

  const trustProxyEnv = process.env["TRUST_PROXY"]?.trim();
  if (trustProxyEnv) {
    const numeric = parseInt(trustProxyEnv, 10);
    if (!isNaN(numeric) && String(numeric) === trustProxyEnv) {
      app.set("trust proxy", numeric);
    } else if (trustProxyEnv.toLowerCase() === "true") {
      app.set("trust proxy", true);
    } else if (trustProxyEnv.toLowerCase() === "false") {
      app.set("trust proxy", false);
    } else {
      app.set("trust proxy", trustProxyEnv);
    }
  }

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // File bytes go directly to Supabase Storage. Keep API payloads below Vercel's
  // function request limit and send only metadata/storage paths through Express.
  app.use(express.json({ limit: "4mb" }));
  app.use(express.urlencoded({ extended: true, limit: "4mb" }));

  // Observability & logging middleware
  app.use(requestIdMiddleware);
  app.use(requestLogger);
  app.use(serverlessTelemetryFlushMiddleware);

  // Health check routes at root
  app.use(healthRouter);

  // Authenticated cron jobs (authenticated via CRON_SECRET, not Supabase user tokens)
  app.use("/api/cron", cronRouter);

  // Public: MCP sign-in servers fetch Sara's OAuth client metadata document from here.
  app.get(CLIENT_METADATA_PATH, getOAuthClientMetadata);

  // Feedback routes: accessible to all users (both guests and authenticated)
  app.use("/api/feedback", attachFeedbackUser, feedbackRouter);

  // API domain routes
  if (process.env["NODE_ENV"] === "production") {
    app.use("/api", requireSupabaseUser);
  } else {
    app.use("/api", attachOptionalSupabaseUser);
  }
  app.use("/api", (req, res, next) => {
    const expectedUserId = req.get("X-Expected-User-Id");
    if (expectedUserId && expectedUserId !== req.principal?.uid) {
      res.status(409).json({
        error: "The signed-in account changed before the request was sent.",
        requestId: req.id,
      });
      return;
    }
    next();
  });
  let seedPromise: Promise<void> | undefined;
  app.use(
    "/api",
    asyncHandler(async (_req, _res, next) => {
      if (!seedPromise) {
        seedPromise = seedBuiltinSkills().catch((err) => {
          console.warn("Could not seed builtin skills; continuing without pre-seeded skills:", err);
        });
      }
      await seedPromise;
      next();
    })
  );
  // After auth (the placeholder key is per user) and before every route that can call a provider.
  app.use("/api", asyncHandler(providerPiiScope));
  app.use("/api", uploadRouter);
  app.use("/api", analyticsRouter);
  app.use("/api", pdfRouter);
  app.use("/api", chatRouter);
  app.use("/api", profileRouter);
  app.use("/api", benchmarksRouter);
  app.use("/api", skillRouter);
  app.use("/api/scheduled-tasks", scheduledTaskRouter);
  app.use("/api/conversations", requireSupabaseUser, conversationRouter);
  const artifacts = new ArtifactRepository(getDatabaseClient(), getDatabaseDriverName());
  app.use(
    "/api/artifacts",
    requireSupabaseUser,
    createArtifactRouter(createArtifactHandlers(artifacts))
  );
  app.use("/api/credentials", requireSupabaseUser, credentialRouter);
  app.use("/api/connectors", requireSupabaseUser, connectorRouter);
  app.use("/api/plugins", requireSupabaseUser, pluginRouter);
  app.use("/api/projects", requireSupabaseUser, projectRouter);
  app.use("/api/privacy", requireSupabaseUser, privacyRouter);

  // Serve built frontend (if present) for production/E2E
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const frontendDist = path.resolve(__dirname, "..", "..", "frontend", "dist");
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get("*", (req, res, next) => {
      if (
        req.path.startsWith("/api") ||
        req.path === "/healthz" ||
        req.path === "/health" ||
        req.path === "/readyz" ||
        req.path.startsWith("/assets/") ||
        Boolean(path.extname(req.path))
      ) {
        return next();
      }
      res.sendFile(path.join(frontendDist, "index.html"));
    });
  }

  // 404 Handler for undefined routes
  app.use((req, res) => {
    res.status(404).json({
      error: `Route not found: ${req.method} ${req.originalUrl}`,
      requestId: req.id,
    });
  });

  // Global Error Handler
  app.use(errorHandler);

  return app;
}
