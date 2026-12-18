import { Router } from "express";
import {
  InstalledPluginsRequestSchema,
  McpOAuthCompleteRequestSchema,
  McpOAuthStartRequestSchema,
  McpServerRequestSchema,
  WebSearchConnectorRequestSchema,
} from "@charan-interiors/contracts";
import { validateBody } from "../../../platform/http/middleware/validate.js";
import { asyncHandler } from "../../../platform/http/middleware/asyncHandler.js";
import { createRateLimiter } from "../../../platform/http/middleware/rateLimiter.js";
import {
  addMcpServer,
  completeMcpOAuth,
  getOAuthClientMetadata,
  listConnectors,
  listInstalledPlugins,
  putInstalledPlugins,
  putWebSearchConnector,
  removeMcpServer,
  removeWebSearchConnector,
  startMcpOAuth,
} from "./connector.controller.js";

export { CLIENT_METADATA_PATH } from "../application/mcpOAuth.js";
export { getOAuthClientMetadata };

function readLimiter() {
  return createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    message: "Too many requests. Please wait and try again.",
  });
}

export const connectorRouter = Router();
connectorRouter.use(readLimiter());

// Saving checks the key or server against the real service, so writes are limited further.
const mutationRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
  message: "Too many connector changes. Please wait and try again.",
});

connectorRouter.get("/", asyncHandler(listConnectors));
connectorRouter.put(
  "/web-search",
  mutationRateLimiter,
  validateBody(WebSearchConnectorRequestSchema),
  asyncHandler(putWebSearchConnector)
);
connectorRouter.delete("/web-search", mutationRateLimiter, asyncHandler(removeWebSearchConnector));
connectorRouter.post(
  "/mcp",
  mutationRateLimiter,
  validateBody(McpServerRequestSchema),
  asyncHandler(addMcpServer)
);
connectorRouter.post(
  "/mcp/oauth/start",
  mutationRateLimiter,
  validateBody(McpOAuthStartRequestSchema),
  asyncHandler(startMcpOAuth)
);
connectorRouter.post(
  "/mcp/oauth/complete",
  mutationRateLimiter,
  validateBody(McpOAuthCompleteRequestSchema),
  asyncHandler(completeMcpOAuth)
);
connectorRouter.delete("/mcp/:name", mutationRateLimiter, asyncHandler(removeMcpServer));

const pluginMutationRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  message: "Too many plugin changes. Please wait and try again.",
});

export const pluginRouter = Router();
pluginRouter.use(readLimiter());
pluginRouter.get("/", asyncHandler(listInstalledPlugins));
pluginRouter.put(
  "/",
  pluginMutationRateLimiter,
  validateBody(InstalledPluginsRequestSchema),
  asyncHandler(putInstalledPlugins)
);
