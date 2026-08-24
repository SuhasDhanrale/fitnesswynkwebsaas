-- Enquiries: lead pipeline. Adds stage + timing to the existing enquiry record
-- and moves free-text notes into a dated remark log.
--
-- Every column is additive with a safe default, so pre-existing enquiries keep
-- working untouched: they land on status 'new' (or 'converted', backfilled from
-- the old is_converted tick) with no dates set.
--
-- is_converted is deliberately KEPT and kept in sync rather than dropped, so a
-- rollback of the app code still reads correct data.

-- Up Migration

ALTER TABLE public.enquiries
  ADD COLUMN IF NOT EXISTS status                TEXT NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS lead_quality          TEXT,
  ADD COLUMN IF NOT EXISTS referred_by_member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referred_by_name      TEXT,
  ADD COLUMN IF NOT EXISTS enquiry_date          BIGINT,
  ADD COLUMN IF NOT EXISTS trial_booked          BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trial_date            BIGINT,
  ADD COLUMN IF NOT EXISTS trial_time            TEXT,
  ADD COLUMN IF NOT EXISTS trial_attended        BOOLEAN,
  ADD COLUMN IF NOT EXISTS last_contact_date     BIGINT,
  ADD COLUMN IF NOT EXISTS next_followup_date    BIGINT,
  ADD COLUMN IF NOT EXISTS expected_joining_date BIGINT,
  ADD COLUMN IF NOT EXISTS converted_date        BIGINT,
  ADD COLUMN IF NOT EXISTS lost_reason           TEXT,
  ADD COLUMN IF NOT EXISTS lost_note             TEXT,
  ADD COLUMN IF NOT EXISTS lost_date             BIGINT;

-- Enquiry Date was previously implicit in `timestamp` (row creation time).
-- It is now editable so old rows can be back-entered from the Excel tracker.
UPDATE public.enquiries SET enquiry_date = timestamp WHERE enquiry_date IS NULL;

-- Old tick -> Converted stage. Everything else stays New.
UPDATE public.enquiries
  SET status = 'converted', converted_date = COALESCE(converted_date, timestamp)
  WHERE is_converted = true AND status = 'new';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'enquiries_status_check'
  ) THEN
    ALTER TABLE public.enquiries
      ADD CONSTRAINT enquiries_status_check
      CHECK (status IN ('new', 'contacted', 'followup', 'trial_booked',
                        'trial_attended', 'converted', 'lost'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'enquiries_lead_quality_check'
  ) THEN
    ALTER TABLE public.enquiries
      ADD CONSTRAINT enquiries_lead_quality_check
      CHECK (lead_quality IS NULL OR lead_quality IN ('hot', 'warm', 'cold'));
  END IF;
END $$;

-- Remarks / Conversation History as a dated log rather than one overwritten box.
CREATE TABLE IF NOT EXISTS public.enquiry_remarks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id  UUID NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
  note        TEXT NOT NULL,
  created_at  BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS enquiry_remarks_enquiry_id_idx
  ON public.enquiry_remarks (enquiry_id, created_at DESC);

-- Existing free-text notes become the first entry in each lead's history.
-- Guarded so re-running the migration cannot duplicate them.
INSERT INTO public.enquiry_remarks (enquiry_id, note, created_at)
SELECT e.id, e.notes, e.timestamp
  FROM public.enquiries e
 WHERE e.notes IS NOT NULL
   AND btrim(e.notes) <> ''
   AND NOT EXISTS (
     SELECT 1 FROM public.enquiry_remarks r WHERE r.enquiry_id = e.id
   );

-- Drives the "Needs Follow-up" block and its count.
CREATE INDEX IF NOT EXISTS enquiries_followup_idx
  ON public.enquiries (next_followup_date)
  WHERE status NOT IN ('converted', 'lost');

CREATE INDEX IF NOT EXISTS enquiries_status_idx ON public.enquiries (status);

-- Down Migration
-- WARNING: destructive. Drops every remark, stage and date recorded against a
-- lead. The original name/phone/source/notes columns are untouched.

DROP INDEX IF EXISTS public.enquiries_status_idx;
DROP INDEX IF EXISTS public.enquiries_followup_idx;

DROP TABLE IF EXISTS public.enquiry_remarks;

ALTER TABLE public.enquiries
  DROP CONSTRAINT IF EXISTS enquiries_status_check,
  DROP CONSTRAINT IF EXISTS enquiries_lead_quality_check;

ALTER TABLE public.enquiries
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS lead_quality,
  DROP COLUMN IF EXISTS referred_by_member_id,
  DROP COLUMN IF EXISTS referred_by_name,
  DROP COLUMN IF EXISTS enquiry_date,
  DROP COLUMN IF EXISTS trial_booked,
  DROP COLUMN IF EXISTS trial_date,
  DROP COLUMN IF EXISTS trial_time,
  DROP COLUMN IF EXISTS trial_attended,
  DROP COLUMN IF EXISTS last_contact_date,
  DROP COLUMN IF EXISTS next_followup_date,
  DROP COLUMN IF EXISTS expected_joining_date,
  DROP COLUMN IF EXISTS converted_date,
  DROP COLUMN IF EXISTS lost_reason,
  DROP COLUMN IF EXISTS lost_note,
  DROP COLUMN IF EXISTS lost_date;
