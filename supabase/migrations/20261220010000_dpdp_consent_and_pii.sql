-- India DPDP Act 2023 & Rules 2025 Compliance Foundation
-- Effective deadline for Data Fiduciary duties: May 13, 2027.
-- Provides:
--   1. Purpose-specific consent ledger (`user_consent_records`) with withdrawal tracking.
--   2. Immutable 1-year processing/security audit log (`privacy_audit_logs`) with append-only guard.
--   3. Strict owner-scoped Row Level Security (RLS) on both tables.

CREATE TABLE IF NOT EXISTS public.user_consent_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('granted', 'withdrawn')),
  granted_at BIGINT NOT NULL,
  withdrawn_at BIGINT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_user_consent_records_user_purpose
  ON public.user_consent_records (user_id, purpose, granted_at DESC);

ALTER TABLE public.user_consent_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_consent_records_owner_all" ON public.user_consent_records;
CREATE POLICY "user_consent_records_owner_all"
  ON public.user_consent_records
  FOR ALL
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

CREATE TABLE IF NOT EXISTS public.privacy_audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  request_id TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '1 year')
);

CREATE INDEX IF NOT EXISTS idx_privacy_audit_logs_user_created
  ON public.privacy_audit_logs (user_id, created_at DESC);

ALTER TABLE public.privacy_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "privacy_audit_logs_owner_select" ON public.privacy_audit_logs;
CREATE POLICY "privacy_audit_logs_owner_select"
  ON public.privacy_audit_logs
  FOR SELECT
  USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "privacy_audit_logs_owner_insert" ON public.privacy_audit_logs;
CREATE POLICY "privacy_audit_logs_owner_insert"
  ON public.privacy_audit_logs
  FOR INSERT
  WITH CHECK (auth.uid()::text = user_id);

CREATE OR REPLACE FUNCTION public.prevent_premature_privacy_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'privacy_audit_logs entries are immutable.';
  END IF;
  IF TG_OP = 'DELETE' AND OLD.expires_at > now() THEN
    RAISE EXCEPTION 'privacy_audit_logs entries cannot be deleted before 1-year DPDP retention expiry (%).', OLD.expires_at;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_privacy_audit_logs_immutable ON public.privacy_audit_logs;
CREATE TRIGGER trg_privacy_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.privacy_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_premature_privacy_audit_mutation();
