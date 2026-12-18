# Choices

1. **Server-side flag, not client storage.** Works across devices and cannot misfire for existing users.
2. **New `user_profiles` table** rather than extending `user_chat_preferences`: profile is not chat instructions.
3. **`answers` jsonb/JSON column** so Claude-matching question changes need no migration.
4. **Backfill existing users as completed** in the Postgres migration; local SQLite has no `auth.users`, so dev accounts simply onboard once.
5. **Skip = completed** with `onboarding_skipped = true`.
