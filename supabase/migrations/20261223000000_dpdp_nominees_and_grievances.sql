-- Wave 18: Persistent DPDP Rules 2025 Nominee (Rule 14) & Grievance (90-day SLA) Tables
-- Separated from 20261222000000_user_spend_limits.sql to prevent migration version collision
-- and uses InitPlan-cached (SELECT auth.uid()::text) RLS policies.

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

ALTER TABLE public.dpdp_nominees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dpdp_grievances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dpdp_nominees_owner_policy" ON public.dpdp_nominees;
CREATE POLICY "dpdp_nominees_owner_policy"
  ON public.dpdp_nominees
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

DROP POLICY IF EXISTS "dpdp_grievances_owner_policy" ON public.dpdp_grievances;
CREATE POLICY "dpdp_grievances_owner_policy"
  ON public.dpdp_grievances
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
