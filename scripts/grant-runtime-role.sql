-- Run once as the migration role after applying migrations, starting on a test branch.
-- Grant membership separately to a fresh Neon login created without neon_superuser access.
BEGIN;

CREATE ROLE fitnesswynk_runtime NOLOGIN;
GRANT USAGE ON SCHEMA public TO fitnesswynk_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.members, public.scheduled_expenses, public.pin_attempts
    TO fitnesswynk_runtime;
GRANT SELECT, INSERT, DELETE ON public.attendance, public.expenses TO fitnesswynk_runtime;
GRANT SELECT, INSERT, UPDATE ON public.enquiries, public.gym_settings, public.member_reminders,
    public.payments, public.tasks TO fitnesswynk_runtime;
GRANT SELECT, INSERT ON public.audit_log, public.enquiry_remarks, public.staff_profiles TO fitnesswynk_runtime;
GRANT INSERT ON public.payment_corrections TO fitnesswynk_runtime;
GRANT SELECT, UPDATE ON public.app_pin TO fitnesswynk_runtime;

GRANT USAGE ON SEQUENCE public.audit_log_id_seq, public.staff_profiles_id_seq TO fitnesswynk_runtime;
GRANT EXECUTE ON FUNCTION public.get_finance_stats(), public.get_finance_summary(integer) TO fitnesswynk_runtime;

COMMIT;
