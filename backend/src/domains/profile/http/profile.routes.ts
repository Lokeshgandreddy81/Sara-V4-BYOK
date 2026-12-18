import { Router, type Request, type Response } from "express";
import {
  UpdateUserProfileRequestSchema,
  type UpdateUserProfileRequest,
} from "@charan-interiors/contracts";
import { requireSupabaseUser } from "../../../platform/auth/supabaseAuth.js";
import { getRequestIdentity } from "../../../platform/auth/identity.js";
import { asyncHandler } from "../../../platform/http/middleware/asyncHandler.js";
import { validateBody } from "../../../platform/http/middleware/validate.js";
import {
  MissingOnboardingConsentError,
  UserProfileRepository,
} from "../repositories/userProfileRepository.js";

export const profileRouter = Router();

async function handleGetProfile(req: Request, res: Response): Promise<void> {
  const { userId } = getRequestIdentity(req);
  res.json(await new UserProfileRepository().get(userId));
}

async function handleSaveProfile(req: Request, res: Response): Promise<void> {
  const { userId } = getRequestIdentity(req);
  const patch = req.body as UpdateUserProfileRequest;
  try {
    res.json(await new UserProfileRepository().save(userId, patch));
  } catch (error) {
    if (!(error instanceof MissingOnboardingConsentError)) throw error;
    res.status(400).json({ error: "consent_required", message: error.message });
  }
}

profileRouter.get("/profile", requireSupabaseUser, asyncHandler(handleGetProfile));
profileRouter.put(
  "/profile",
  requireSupabaseUser,
  validateBody(UpdateUserProfileRequestSchema),
  asyncHandler(handleSaveProfile)
);
