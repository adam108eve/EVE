-- Hosted EVE only. Keep trigger invocation intact and block direct browser calls.
BEGIN;
SET LOCAL lock_timeout='2s';
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable(), public.touch_hackathon_updated_at() FROM PUBLIC, anon, authenticated;
COMMIT;
