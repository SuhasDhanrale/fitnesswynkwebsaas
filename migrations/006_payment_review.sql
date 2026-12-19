-- Payment review: cancel double entries without deleting them.
--
-- WHY: a scan on 2026-12-19 found the same payment logged two or three times
-- (same member, same amount, same plan start date). Deleting a payment would
-- lose the record of what happened, so a double entry is *cancelled* instead:
-- it stays in the table, is shown crossed out, and is left out of every total.
--
--   cancelled_at          epoch ms when an owner cancelled it; NULL = counts.
--   cancelled_by          staff name from the signed session.
--   cancel_reason         short note, e.g. "Double entry".
--   duplicate_checked_at  epoch ms when an owner said "not a double, keep
--                         both"; such payments are never flagged again.
--
-- Additive only: four nullable columns, no defaults to backfill, so it is
-- safe on the live table and old code keeps working.
--
-- The three stored functions that total payments are replaced with copies
-- that skip cancelled rows. Apart from `AND cancelled_at IS NULL` they are
-- identical to the versions read from the database on 2026-12-19.

-- Up Migration

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS cancelled_at BIGINT,
  ADD COLUMN IF NOT EXISTS cancelled_by TEXT,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
  ADD COLUMN IF NOT EXISTS duplicate_checked_at BIGINT;

CREATE OR REPLACE FUNCTION public.get_dashboard_stats()
 RETURNS json
 LANGUAGE plpgsql
AS $function$ DECLARE today_midnight BIGINT; month_start BIGINT; month_end BIGINT; now_ts BIGINT; week_ahead BIGINT; result json; BEGIN today_midnight := EXTRACT(EPOCH FROM date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000; month_start := EXTRACT(EPOCH FROM date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000; month_end := EXTRACT(EPOCH FROM (date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month'))::BIGINT * 1000; now_ts := EXTRACT(EPOCH FROM NOW())::BIGINT * 1000; week_ahead := now_ts + (7 * 24 * 60 * 60 * 1000); SELECT json_build_object('active_members', (SELECT COUNT(*) FROM public.members WHERE expiry_date > now_ts), 'present_today', (SELECT COUNT(*) FROM public.attendance WHERE date = today_midnight), 'expiring_soon', (SELECT COUNT(*) FROM public.members WHERE expiry_date > now_ts AND expiry_date <= week_ahead), 'expired_members', (SELECT COUNT(*) FROM public.members WHERE expiry_date <= now_ts), 'monthly_collection', COALESCE((SELECT SUM(amount) FROM public.payments WHERE timestamp >= month_start AND timestamp < month_end AND cancelled_at IS NULL), 0)) INTO result; RETURN result; END; $function$;

CREATE OR REPLACE FUNCTION public.get_finance_stats()
 RETURNS json
 LANGUAGE plpgsql
AS $function$ DECLARE now_tz TIMESTAMPTZ; this_month_start BIGINT; this_month_end BIGINT; last_month_start BIGINT; last_month_end BIGINT; result json; BEGIN now_tz := NOW() AT TIME ZONE 'Asia/Kolkata'; this_month_start := EXTRACT(EPOCH FROM date_trunc('month', now_tz))::BIGINT * 1000; this_month_end := EXTRACT(EPOCH FROM (date_trunc('month', now_tz) + INTERVAL '1 month'))::BIGINT * 1000; last_month_start := EXTRACT(EPOCH FROM (date_trunc('month', now_tz) - INTERVAL '1 month'))::BIGINT * 1000; last_month_end := this_month_start; SELECT json_build_object('this_month_income', COALESCE((SELECT SUM(amount) FROM public.payments WHERE timestamp >= this_month_start AND timestamp < this_month_end AND cancelled_at IS NULL), 0), 'last_month_income', COALESCE((SELECT SUM(amount) FROM public.payments WHERE timestamp >= last_month_start AND timestamp < last_month_end AND cancelled_at IS NULL), 0), 'all_time_income', COALESCE((SELECT SUM(amount) FROM public.payments WHERE cancelled_at IS NULL), 0), 'this_month_expenses', COALESCE((SELECT SUM(amount) FROM public.expenses WHERE date >= this_month_start AND date < this_month_end), 0), 'last_month_expenses', COALESCE((SELECT SUM(amount) FROM public.expenses WHERE date >= last_month_start AND date < last_month_end), 0), 'all_time_expenses', COALESCE((SELECT SUM(amount) FROM public.expenses), 0)) INTO result; RETURN result; END; $function$;

CREATE OR REPLACE FUNCTION public.get_finance_summary(days_back integer)
 RETURNS json
 LANGUAGE plpgsql
AS $function$ DECLARE since_ts BIGINT; result json; BEGIN since_ts := (EXTRACT(EPOCH FROM NOW())::BIGINT - (days_back * 86400)) * 1000; SELECT json_agg(monthly ORDER BY monthly.month_start) INTO result FROM (SELECT to_char(to_timestamp(gs / 1000) AT TIME ZONE 'Asia/Kolkata', 'Mon YYYY') AS month_label, gs AS month_start, COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.cancelled_at IS NULL AND p.timestamp >= gs AND p.timestamp < gs + (EXTRACT(EPOCH FROM (date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month') - date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000)), 0) AS income, COALESCE((SELECT SUM(e.amount) FROM public.expenses e WHERE e.date >= gs AND e.date < gs + (EXTRACT(EPOCH FROM (date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month') - date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000)), 0) AS expenses FROM (SELECT EXTRACT(EPOCH FROM generate_series(date_trunc('month', to_timestamp(since_ts/1000) AT TIME ZONE 'Asia/Kolkata'), date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata'), '1 month'))::BIGINT * 1000 AS gs) months) monthly; RETURN COALESCE(result, '[]'::json); END; $function$;

-- Down Migration
-- WARNING: do not run on production. Dropping the columns un-cancels every
-- cancelled payment, so double entries count in the totals again. To undo one
-- cancellation, set its cancelled_at back to NULL instead.

CREATE OR REPLACE FUNCTION public.get_dashboard_stats()
 RETURNS json
 LANGUAGE plpgsql
AS $function$ DECLARE today_midnight BIGINT; month_start BIGINT; month_end BIGINT; now_ts BIGINT; week_ahead BIGINT; result json; BEGIN today_midnight := EXTRACT(EPOCH FROM date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000; month_start := EXTRACT(EPOCH FROM date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000; month_end := EXTRACT(EPOCH FROM (date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month'))::BIGINT * 1000; now_ts := EXTRACT(EPOCH FROM NOW())::BIGINT * 1000; week_ahead := now_ts + (7 * 24 * 60 * 60 * 1000); SELECT json_build_object('active_members', (SELECT COUNT(*) FROM public.members WHERE expiry_date > now_ts), 'present_today', (SELECT COUNT(*) FROM public.attendance WHERE date = today_midnight), 'expiring_soon', (SELECT COUNT(*) FROM public.members WHERE expiry_date > now_ts AND expiry_date <= week_ahead), 'expired_members', (SELECT COUNT(*) FROM public.members WHERE expiry_date <= now_ts), 'monthly_collection', COALESCE((SELECT SUM(amount) FROM public.payments WHERE timestamp >= month_start AND timestamp < month_end), 0)) INTO result; RETURN result; END; $function$;

CREATE OR REPLACE FUNCTION public.get_finance_stats()
 RETURNS json
 LANGUAGE plpgsql
AS $function$ DECLARE now_tz TIMESTAMPTZ; this_month_start BIGINT; this_month_end BIGINT; last_month_start BIGINT; last_month_end BIGINT; result json; BEGIN now_tz := NOW() AT TIME ZONE 'Asia/Kolkata'; this_month_start := EXTRACT(EPOCH FROM date_trunc('month', now_tz))::BIGINT * 1000; this_month_end := EXTRACT(EPOCH FROM (date_trunc('month', now_tz) + INTERVAL '1 month'))::BIGINT * 1000; last_month_start := EXTRACT(EPOCH FROM (date_trunc('month', now_tz) - INTERVAL '1 month'))::BIGINT * 1000; last_month_end := this_month_start; SELECT json_build_object('this_month_income', COALESCE((SELECT SUM(amount) FROM public.payments WHERE timestamp >= this_month_start AND timestamp < this_month_end), 0), 'last_month_income', COALESCE((SELECT SUM(amount) FROM public.payments WHERE timestamp >= last_month_start AND timestamp < last_month_end), 0), 'all_time_income', COALESCE((SELECT SUM(amount) FROM public.payments), 0), 'this_month_expenses', COALESCE((SELECT SUM(amount) FROM public.expenses WHERE date >= this_month_start AND date < this_month_end), 0), 'last_month_expenses', COALESCE((SELECT SUM(amount) FROM public.expenses WHERE date >= last_month_start AND date < last_month_end), 0), 'all_time_expenses', COALESCE((SELECT SUM(amount) FROM public.expenses), 0)) INTO result; RETURN result; END; $function$;

CREATE OR REPLACE FUNCTION public.get_finance_summary(days_back integer)
 RETURNS json
 LANGUAGE plpgsql
AS $function$ DECLARE since_ts BIGINT; result json; BEGIN since_ts := (EXTRACT(EPOCH FROM NOW())::BIGINT - (days_back * 86400)) * 1000; SELECT json_agg(monthly ORDER BY monthly.month_start) INTO result FROM (SELECT to_char(to_timestamp(gs / 1000) AT TIME ZONE 'Asia/Kolkata', 'Mon YYYY') AS month_label, gs AS month_start, COALESCE((SELECT SUM(p.amount) FROM public.payments p WHERE p.timestamp >= gs AND p.timestamp < gs + (EXTRACT(EPOCH FROM (date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month') - date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000)), 0) AS income, COALESCE((SELECT SUM(e.amount) FROM public.expenses e WHERE e.date >= gs AND e.date < gs + (EXTRACT(EPOCH FROM (date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 month') - date_trunc('month', to_timestamp(gs/1000) AT TIME ZONE 'Asia/Kolkata'))::BIGINT * 1000)), 0) AS expenses FROM (SELECT EXTRACT(EPOCH FROM generate_series(date_trunc('month', to_timestamp(since_ts/1000) AT TIME ZONE 'Asia/Kolkata'), date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata'), '1 month'))::BIGINT * 1000 AS gs) months) monthly; RETURN COALESCE(result, '[]'::json); END; $function$;

ALTER TABLE public.payments
  DROP COLUMN IF EXISTS duplicate_checked_at,
  DROP COLUMN IF EXISTS cancel_reason,
  DROP COLUMN IF EXISTS cancelled_by,
  DROP COLUMN IF EXISTS cancelled_at;
