-- Wave 17: Persistent INR Spend Circuit Breaker & DPDP Rules 2025 Tables
-- Eliminates in-memory Map cold-start resets on Vercel serverless instances.

CREATE TABLE IF NOT EXISTS public.user_spend_limits (
  user_id TEXT PRIMARY KEY,
  monthly_cap_paise BIGINT NOT NULL DEFAULT 50000,
  daily_cap_paise BIGINT NOT NULL DEFAULT 15000,
  per_run_cap_paise BIGINT NOT NULL DEFAULT 5000,
  current_month_spend_paise BIGINT NOT NULL DEFAULT 0,
  current_day_spend_paise BIGINT NOT NULL DEFAULT 0,
  month_window_key TEXT NOT NULL,
  day_window_key TEXT NOT NULL,
  beta_swarm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.dpdp_nominees (
  user_id TEXT PRIMARY KEY,
  nominee_name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.dpdp_grievances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  sla_due_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_dpdp_grievances_user_created
  ON public.dpdp_grievances (user_id, created_at DESC);

ALTER TABLE public.user_spend_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dpdp_nominees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dpdp_grievances ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_spend_limits' AND policyname = 'user_spend_limits_owner_policy'
  ) THEN
    CREATE POLICY user_spend_limits_owner_policy ON public.user_spend_limits
      USING (auth.uid()::text = user_id)
      WITH CHECK (auth.uid()::text = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'dpdp_nominees' AND policyname = 'dpdp_nominees_owner_policy'
  ) THEN
    CREATE POLICY dpdp_nominees_owner_policy ON public.dpdp_nominees
      USING (auth.uid()::text = user_id)
      WITH CHECK (auth.uid()::text = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'dpdp_grievances' AND policyname = 'dpdp_grievances_owner_policy'
  ) THEN
    CREATE POLICY dpdp_grievances_owner_policy ON public.dpdp_grievances
      USING (auth.uid()::text = user_id)
      WITH CHECK (auth.uid()::text = user_id);
  END IF;
END $$;
