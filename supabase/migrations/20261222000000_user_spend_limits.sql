-- Wave 11 (P0-4 & Cut #1): Per-user INR/paise spend circuit breaker & default-off Swarm flag.
-- Uses InitPlan-cached (SELECT auth.uid()::text) RLS and transaction-safe window rollovers.

CREATE TABLE IF NOT EXISTS public.user_spend_limits (
  user_id TEXT PRIMARY KEY,
  monthly_cap_paise BIGINT NOT NULL DEFAULT 50000 CHECK (monthly_cap_paise >= 0),
  daily_cap_paise BIGINT NOT NULL DEFAULT 15000 CHECK (daily_cap_paise >= 0),
  per_run_cap_paise BIGINT NOT NULL DEFAULT 5000 CHECK (per_run_cap_paise >= 0),
  current_month_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (current_month_spend_paise >= 0),
  current_day_spend_paise BIGINT NOT NULL DEFAULT 0 CHECK (current_day_spend_paise >= 0),
  month_window_key TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'),
  day_window_key TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD'),
  beta_swarm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_spend_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_spend_limits_select_own" ON public.user_spend_limits;
CREATE POLICY "user_spend_limits_select_own"
  ON public.user_spend_limits
  FOR SELECT
  USING (user_id = (SELECT auth.uid()::text));

DROP POLICY IF EXISTS "user_spend_limits_insert_own" ON public.user_spend_limits;
CREATE POLICY "user_spend_limits_insert_own"
  ON public.user_spend_limits
  FOR INSERT
  WITH CHECK (user_id = (SELECT auth.uid()::text));

DROP POLICY IF EXISTS "user_spend_limits_update_own" ON public.user_spend_limits;
CREATE POLICY "user_spend_limits_update_own"
  ON public.user_spend_limits
  FOR UPDATE
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

CREATE OR REPLACE FUNCTION public.check_and_reserve_spend_paise(
  p_user_id TEXT,
  p_estimated_paise BIGINT,
  p_run_spent_paise BIGINT DEFAULT 0,
  p_month_key TEXT DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'),
  p_day_key TEXT DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
)
RETURNS TABLE (
  allowed BOOLEAN,
  reason TEXT,
  remaining_daily_paise BIGINT,
  remaining_monthly_paise BIGINT,
  remaining_run_paise BIGINT
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_row public.user_spend_limits%ROWTYPE;
  v_day_spend BIGINT;
  v_month_spend BIGINT;
BEGIN
  IF p_estimated_paise < 0 THEN
    RAISE EXCEPTION 'p_estimated_paise must be non-negative';
  END IF;

  INSERT INTO public.user_spend_limits (user_id, month_window_key, day_window_key)
  VALUES (p_user_id, p_month_key, p_day_key)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.user_spend_limits
  WHERE user_id = p_user_id
  FOR UPDATE;

  v_month_spend := CASE WHEN v_row.month_window_key = p_month_key THEN v_row.current_month_spend_paise ELSE 0 END;
  v_day_spend := CASE WHEN v_row.day_window_key = p_day_key THEN v_row.current_day_spend_paise ELSE 0 END;

  IF p_run_spent_paise + p_estimated_paise > v_row.per_run_cap_paise THEN
    RETURN QUERY SELECT
      FALSE,
      'PER_RUN_CAP_EXCEEDED'::TEXT,
      GREATEST(0, v_row.daily_cap_paise - v_day_spend),
      GREATEST(0, v_row.monthly_cap_paise - v_month_spend),
      GREATEST(0, v_row.per_run_cap_paise - p_run_spent_paise);
    RETURN;
  END IF;

  IF v_day_spend + p_estimated_paise > v_row.daily_cap_paise THEN
    RETURN QUERY SELECT
      FALSE,
      'DAILY_CAP_EXCEEDED'::TEXT,
      GREATEST(0, v_row.daily_cap_paise - v_day_spend),
      GREATEST(0, v_row.monthly_cap_paise - v_month_spend),
      GREATEST(0, v_row.per_run_cap_paise - p_run_spent_paise);
    RETURN;
  END IF;

  IF v_month_spend + p_estimated_paise > v_row.monthly_cap_paise THEN
    RETURN QUERY SELECT
      FALSE,
      'MONTHLY_CAP_EXCEEDED'::TEXT,
      GREATEST(0, v_row.daily_cap_paise - v_day_spend),
      GREATEST(0, v_row.monthly_cap_paise - v_month_spend),
      GREATEST(0, v_row.per_run_cap_paise - p_run_spent_paise);
    RETURN;
  END IF;

  UPDATE public.user_spend_limits
  SET
    current_month_spend_paise = v_month_spend + p_estimated_paise,
    current_day_spend_paise = v_day_spend + p_estimated_paise,
    month_window_key = p_month_key,
    day_window_key = p_day_key,
    updated_at = NOW()
  WHERE user_id = p_user_id;

  RETURN QUERY SELECT
    TRUE,
    'OK'::TEXT,
    GREATEST(0, v_row.daily_cap_paise - (v_day_spend + p_estimated_paise)),
    GREATEST(0, v_row.monthly_cap_paise - (v_month_spend + p_estimated_paise)),
    GREATEST(0, v_row.per_run_cap_paise - (p_run_spent_paise + p_estimated_paise));
END;
$$;
