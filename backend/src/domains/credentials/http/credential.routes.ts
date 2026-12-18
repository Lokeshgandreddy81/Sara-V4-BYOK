import { Router } from "express";
import {
  ProviderCredentialRequestSchema,
  ProviderEndpointRequestSchema,
  ProviderOAuthCompleteRequestSchema,
  ProviderOAuthStartRequestSchema,
} from "@charan-interiors/contracts";
import { validateBody } from "../../../platform/http/middleware/validate.js";
import { asyncHandler } from "../../../platform/http/middleware/asyncHandler.js";
import { createRateLimiter } from "../../../platform/http/middleware/rateLimiter.js";
import {
  listCredentials,
  putCredential,
  removeCredential,
  updateCredentialEndpoint,
  getAttestation,
  checkGoogleModelAccess,
  checkProviderModels,
} from "./credential.controller.js";
import { completeProviderSignIn, startProviderSignIn } from "./providerOAuth.controller.js";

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
credentialRouter.post(
  "/:provider/oauth/start",
  mutationRateLimiter,
  validateBody(ProviderOAuthStartRequestSchema),
  asyncHandler(startProviderSignIn)
);
credentialRouter.post(
  "/:provider/oauth/complete",
  mutationRateLimiter,
  validateBody(ProviderOAuthCompleteRequestSchema),
  asyncHandler(completeProviderSignIn)
);
credentialRouter.delete("/:provider", mutationRateLimiter, asyncHandler(removeCredential));
