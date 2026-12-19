-- Owner / Admin roles.
--
-- WHY: everyone used to share one PIN, and the profile picker was only a name
-- tag — the server could not tell who was logged in, so it could not keep the
-- gym's earnings away from front-desk staff. Each profile now has a role, and
-- each role has its own PIN:
--
--   owner  → app_pin.pin        (the PIN the owners already use; unchanged)
--   admin  → app_pin.admin_pin  (set separately — never written into this file,
--                                so the PIN does not live in git history)
--
-- Every existing profile defaults to 'owner' so nobody loses access when this
-- runs; the front-desk profile is switched to 'admin' below.
--
-- ADDITIVE ONLY. This runs against the live database (see .env.local).

-- Up Migration

ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'owner';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'staff_profiles_role_check'
  ) THEN
    ALTER TABLE public.staff_profiles
      ADD CONSTRAINT staff_profiles_role_check CHECK (role IN ('owner', 'admin'));
  END IF;
END $$;

-- bcrypt hash of the admin PIN. NULL means "not set yet": admin profiles
-- cannot log in until an owner sets it, which fails closed.
ALTER TABLE public.app_pin
  ADD COLUMN IF NOT EXISTS admin_pin TEXT;

UPDATE public.staff_profiles SET role = 'admin' WHERE name = 'Admin';

-- Down Migration

ALTER TABLE public.app_pin DROP COLUMN IF EXISTS admin_pin;
ALTER TABLE public.staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_role_check;
ALTER TABLE public.staff_profiles DROP COLUMN IF EXISTS role;
