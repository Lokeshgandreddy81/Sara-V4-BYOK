import {
  UserProfileAnswersSchema,
  type UpdateUserProfileRequest,
  type UserProfile,
} from "@charan-interiors/contracts";
import type { Database as BetterSqliteDatabase } from "better-sqlite3";
import {
  asDatabaseClient,
  type DatabaseClient,
} from "../../../platform/database/databaseClient.js";

interface UserProfileRow {
  display_name: string;
  profession: string;
  answers: unknown;
  onboarding_completed_at: number | string | null;
  onboarding_skipped: boolean | number | null;
}

function parseAnswers(raw: unknown): UserProfile["answers"] {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const parsed = UserProfileAnswersSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : {};
}

function toProfile(row: UserProfileRow | undefined): UserProfile {
  const completedAt =
    row?.onboarding_completed_at === null || row?.onboarding_completed_at === undefined
      ? null
      : Number(row.onboarding_completed_at);
  return {
    displayName: row?.display_name ?? "",
    profession: row?.profession ?? "",
    answers: parseAnswers(row?.answers),
    onboardingCompletedAt: completedAt,
    onboardingSkipped: Boolean(row?.onboarding_skipped),
    // No row, or not yet completed, means a brand-new account that still needs onboarding.
    needsOnboarding: completedAt === null,
  };
}

/** Consent the onboarding flow must record before an account can finish onboarding. */
export const REQUIRED_CONSENT_ANSWERS = ["ageConfirmedAt", "termsAcceptedAt"] as const;

export class MissingOnboardingConsentError extends Error {
  constructor() {
    super("Confirm your age and accept the Terms of Service to finish setting up your account.");
    this.name = "MissingOnboardingConsentError";
  }
}

/**
 * Owner-scoped storage for the per-account profile captured by onboarding.
 * Every query binds the caller's `userId`.
 */
export class UserProfileRepository {
  private readonly db: DatabaseClient;

  constructor(db?: DatabaseClient | BetterSqliteDatabase) {
    this.db = asDatabaseClient(db);
  }

  async get(userId: string): Promise<UserProfile> {
    const row = await this.db.get<UserProfileRow>(
      `SELECT display_name, profession, answers, onboarding_completed_at, onboarding_skipped
       FROM user_profiles
       WHERE user_id = ?`,
      [userId]
    );
    return toProfile(row);
  }

  async save(userId: string, patch: UpdateUserProfileRequest): Promise<UserProfile> {
    const existing = await this.get(userId);
    const now = Date.now();
    const displayName = patch.displayName ?? existing.displayName;
    const profession = patch.profession ?? existing.profession;
    // Merge so later edits never drop earlier answers such as consent timestamps.
    const answers = patch.answers ? { ...existing.answers, ...patch.answers } : existing.answers;
    const completing = patch.complete === true && existing.onboardingCompletedAt === null;
    if (
      completing &&
      !REQUIRED_CONSENT_ANSWERS.every((key) => {
        const value = answers[key];
        return typeof value === "string" && value.trim().length > 0;
      })
    ) {
      throw new MissingOnboardingConsentError();
    }
    const completedAt = existing.onboardingCompletedAt ?? (completing ? now : null);
    const skipped = existing.onboardingCompletedAt
      ? existing.onboardingSkipped
      : patch.complete
        ? Boolean(patch.skipped)
        : false;

    await this.db.run(
      `INSERT INTO user_profiles
         (user_id, display_name, profession, answers, onboarding_completed_at, onboarding_skipped, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = excluded.display_name,
         profession = excluded.profession,
         answers = excluded.answers,
         onboarding_completed_at = excluded.onboarding_completed_at,
         onboarding_skipped = excluded.onboarding_skipped,
         updated_at = excluded.updated_at`,
      [userId, displayName, profession, JSON.stringify(answers), completedAt, skipped ? 1 : 0, now]
    );
    return this.get(userId);
  }
}
