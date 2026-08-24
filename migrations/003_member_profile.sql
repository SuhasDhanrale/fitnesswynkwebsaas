-- Members: the optional-but-valuable profile fields — birthday, Instagram
-- handle, who referred them, and whether the consent form is on file.
--
-- Every column is nullable (or defaults to false), so every existing member
-- keeps working untouched and the Add Member flow stays a 10-second job: none
-- of this blocks a save.
--
-- Birthday is stored as three parts rather than a DATE on purpose. Plenty of
-- members will give "14th March" without wanting to state the year, and a DATE
-- cannot hold that. Split columns also make "whose birthday is this week?" a
-- plain integer comparison instead of EXTRACT() gymnastics.
--
-- referred_by_member_id / referred_by_name deliberately mirror the enquiry
-- columns added in 002, so a referral recorded on a lead carries the same shape
-- once that lead converts into a member.

-- Up Migration

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS birth_day             SMALLINT,
  ADD COLUMN IF NOT EXISTS birth_month           SMALLINT,
  ADD COLUMN IF NOT EXISTS birth_year            SMALLINT,
  ADD COLUMN IF NOT EXISTS instagram_handle      TEXT,
  ADD COLUMN IF NOT EXISTS referred_by_member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referred_by_name      TEXT,
  ADD COLUMN IF NOT EXISTS consent_form_signed   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_signed_at     BIGINT;

DO $$
BEGIN
  -- Day and month always travel together: a bare day is not a birthday.
  -- 31 is allowed for every month; the UI never offers an impossible pair and
  -- pinning it tighter here would need a CASE per month for no real gain.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'members_birthday_check'
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_birthday_check
      CHECK (
        (birth_day IS NULL AND birth_month IS NULL)
        OR (birth_day BETWEEN 1 AND 31 AND birth_month BETWEEN 1 AND 12)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'members_birth_year_check'
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_birth_year_check
      CHECK (birth_year IS NULL OR birth_year BETWEEN 1900 AND 2100);
  END IF;

  -- Instagram handles: letters, digits, dot, underscore, max 30 — Instagram's
  -- own rule. Stored bare (no '@', no URL); the app normalises before saving.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'members_instagram_check'
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_instagram_check
      CHECK (instagram_handle IS NULL OR instagram_handle ~ '^[A-Za-z0-9._]{1,30}$');
  END IF;
END $$;

-- Drives the dashboard birthday card and the "birthdays this month" audience.
CREATE INDEX IF NOT EXISTS members_birthday_idx
  ON public.members (birth_month, birth_day)
  WHERE birth_month IS NOT NULL;

-- Drives the referral count shown on a referrer's profile.
CREATE INDEX IF NOT EXISTS members_referred_by_idx
  ON public.members (referred_by_member_id)
  WHERE referred_by_member_id IS NOT NULL;

-- Drives the "Consent pending" roster filter.
CREATE INDEX IF NOT EXISTS members_consent_pending_idx
  ON public.members (consent_form_signed)
  WHERE consent_form_signed = false;

-- Down Migration
-- WARNING: destructive. Drops every birthday, Instagram handle, referral link
-- and consent tick recorded against a member.

DROP INDEX IF EXISTS public.members_consent_pending_idx;
DROP INDEX IF EXISTS public.members_referred_by_idx;
DROP INDEX IF EXISTS public.members_birthday_idx;

ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS members_birthday_check,
  DROP CONSTRAINT IF EXISTS members_birth_year_check,
  DROP CONSTRAINT IF EXISTS members_instagram_check;

ALTER TABLE public.members
  DROP COLUMN IF EXISTS birth_day,
  DROP COLUMN IF EXISTS birth_month,
  DROP COLUMN IF EXISTS birth_year,
  DROP COLUMN IF EXISTS instagram_handle,
  DROP COLUMN IF EXISTS referred_by_member_id,
  DROP COLUMN IF EXISTS referred_by_name,
  DROP COLUMN IF EXISTS consent_form_signed,
  DROP COLUMN IF EXISTS consent_signed_at;
