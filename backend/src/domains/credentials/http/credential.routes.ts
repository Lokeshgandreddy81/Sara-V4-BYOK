import { Router } from "express";
import {
  ProviderCredentialRequestSchema,
  ProviderEndpointRequestSchema,
} from "@charan-interiors/contracts";
import { validateBody } from "../../../platform/http/middleware/validate.js";
import { asyncHandler } from "../../../platform/http/middleware/asyncHandler.js";
import { createRateLimiter } from "../../../platform/http/middleware/rateLimiter.js";
import {
  listCredentials,
  getCapabilities,
  putCredential,
  removeCredential,
  updateCredentialEndpoint,
  getAttestation,
  checkGoogleModelAccess,
  checkProviderModels,
  checkSignedOutProviderModels,
} from "./credential.controller.js";

export const credentialRouter = Router();

// Rate limiter for read requests (60 requests / minute)
const readRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  message: "Too many credential requests. Please wait and try again.",
});

// Stricter rate limiter for write/mutation operations (20 requests / minute)
const mutationRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  message: "Too many credential mutation attempts. Please wait and try again.",
});

credentialRouter.use(readRateLimiter);

credentialRouter.get("/", asyncHandler(listCredentials));
credentialRouter.get("/capabilities", getCapabilities);
credentialRouter.get("/attestation", getAttestation);
credentialRouter.post(
  "/google/models/check",
  mutationRateLimiter,
  asyncHandler(checkGoogleModelAccess)
);
credentialRouter.post(
  "/:provider/models/check",
  mutationRateLimiter,
  asyncHandler(checkProviderModels)
);
credentialRouter.put(
  "/",
  mutationRateLimiter,
  validateBody(ProviderCredentialRequestSchema),
  asyncHandler(putCredential)
);
credentialRouter.patch(
  "/",
  mutationRateLimiter,
  validateBody(ProviderEndpointRequestSchema),
  asyncHandler(updateCredentialEndpoint)
);
credentialRouter.delete("/:provider", mutationRateLimiter, asyncHandler(removeCredential));

/**
 * Unauthenticated draft-key model probes for signed-out users. The controller locks each probe
 * to the provider's catalog endpoint and never reads or writes the vault; this limiter keeps the
 * route from being used as a bulk key-checking service (10 probes / minute per client IP).
 */
export const publicCredentialRouter = Router();

const signedOutProbeRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 10,
  message: "Too many key checks. Sign in or wait a minute and try again.",
  keyGenerator: (req) => `signed-out:${req.ip || req.socket.remoteAddress || "unknown"}`,
});

publicCredentialRouter.post(
  "/:provider/models/check",
  signedOutProbeRateLimiter,
  asyncHandler(checkSignedOutProviderModels)
);
