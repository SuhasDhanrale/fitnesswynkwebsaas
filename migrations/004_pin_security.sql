-- PIN brute-force protection: a shared attempt counter plus device trust.
--
-- WHY: the login limiter used to live in server memory (src/lib/rateLimit.ts).
-- On Vercel every serverless instance holds its own copy and instances are
-- created and discarded constantly, so "3 attempts per day" was really
-- "3 attempts per instance" and reset over and over. Against a 4-digit PIN
-- (10,000 combinations) that is not a meaningful limit. Moving the counter into
-- Postgres makes it one shared number that actually holds.
--
-- Counting is GLOBAL, not per-IP: there is one gym and one shared PIN, and
-- rotating IP addresses is free for an attacker, so per-IP buckets measure the
-- wrong thing.
--
-- device_trust_version is the lever behind "Forget all devices". Every trusted
-- device cookie carries the version it was issued under; bumping this integer
-- invalidates all of them at once, which is what you want when a tablet or
-- phone goes missing.

-- Up Migration

CREATE TABLE IF NOT EXISTS public.pin_attempts (
  -- 'trusted' (a device that has logged in before) or 'unknown' (everyone else).
  bucket       TEXT PRIMARY KEY,
  fail_count   INTEGER NOT NULL DEFAULT 0,
  -- Epoch milliseconds, matching the BIGINT time convention used elsewhere.
  window_start BIGINT NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_pin
  ADD COLUMN IF NOT EXISTS device_trust_version INTEGER NOT NULL DEFAULT 1;

-- Down Migration

ALTER TABLE public.app_pin
  DROP COLUMN IF EXISTS device_trust_version;

DROP TABLE IF EXISTS public.pin_attempts;
