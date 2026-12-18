import {
  UserProfileSchema,
  type UpdateUserProfileRequest,
  type UserProfile,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../api/chatApi";

type Fetcher = typeof authenticatedChatFetch;

/** A hung profile request must not hold every protected page on a spinner. */
const PROFILE_LOAD_TIMEOUT_MS = 8_000;

/** Loads the signed-in user's profile, or `null` when it cannot be read. */
export async function fetchUserProfile(
  expectedUserId?: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<UserProfile | null> {
  try {
    const response = await fetcher(
      "/api/profile",
      { method: "GET", signal: AbortSignal.timeout(PROFILE_LOAD_TIMEOUT_MS) },
      expectedUserId
    );
    if (!response.ok) return null;
    const parsed = UserProfileSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Saves onboarding answers. Throws when the server rejects the update. */
export async function saveUserProfile(
  patch: UpdateUserProfileRequest,
  expectedUserId?: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<UserProfile> {
  const response = await fetcher(
    "/api/profile",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    },
    expectedUserId
  );
  if (!response.ok) throw new Error("Could not save your profile. Please try again.");
  return UserProfileSchema.parse(await response.json());
}
