-- For legacy installations missing the history migration after payment hardening.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
CREATE TABLE public.submission_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "registrationId" text NOT NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
  "submittedAt" timestamptz NOT NULL
);
CREATE INDEX submission_history_registration_idx ON public.submission_history ("registrationId", "submittedAt");
ALTER TABLE public.submission_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.submission_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.submission_history TO service_role;

CREATE FUNCTION public.guard_submission_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE event_row public.hackathons%ROWTYPE;
BEGIN
  SELECT h.* INTO event_row FROM public.hackathons h
    JOIN public.registrations r ON r."hackathonId" = h.id
    WHERE r.id = NEW."registrationId" FOR SHARE OF h;
  IF NOT FOUND OR event_row.status <> 'LIVE' OR event_row."startAt" > clock_timestamp()
      OR event_row."endAt" <= clock_timestamp() THEN
    RAISE EXCEPTION 'Submissions are closed' USING ERRCODE = 'P1001';
  END IF;
  NEW."submittedAt" := clock_timestamp();
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO public.submission_history ("registrationId", "submittedAt")
      VALUES (OLD."registrationId", OLD."submittedAt");
    NEW.score := NULL;
    NEW."adminFeedback" := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_submission_version() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_submission_version() TO service_role;
CREATE TRIGGER guard_submission_version BEFORE INSERT OR UPDATE OF "submittedAt" ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_version();

NOTIFY pgrst, 'reload schema';
COMMIT;
