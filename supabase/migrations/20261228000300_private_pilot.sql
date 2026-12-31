-- First open or upcoming event only. Review the selected event before rollout.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.hackathons ADD COLUMN "isPilot" boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_pilot ON public.hackathons ("isPilot") WHERE "isPilot";
ALTER TABLE public.hackathons ADD CONSTRAINT pilot_capacity
  CHECK (NOT "isPilot" OR ("maxRealParticipants" = 5 AND "totalSlots" = 5));

-- No historical results are modified and no registrations are evicted.
DO $$
DECLARE target text;
BEGIN
  SELECT id INTO target FROM public.hackathons
    WHERE NOT "resultsPublished" AND status IN ('UPCOMING','LIVE') AND "endAt" > clock_timestamp()
    ORDER BY "startAt", "createdAt", id LIMIT 1;
  IF target IS NOT NULL THEN
    IF (SELECT count(*) FROM public.registrations WHERE "hackathonId"=target)>5 THEN
      RAISE EXCEPTION 'Review existing pilot registrations before migration';
    END IF;
    UPDATE public.hackathons SET "isPilot"=true,"maxRealParticipants"=5,"totalSlots"=5 WHERE id=target;
  END IF;
END $$;

CREATE FUNCTION public.guard_pilot_event() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_OP='INSERT' OR (NOT OLD."isPilot" AND NEW.status IN ('UPCOMING','LIVE')
    AND NEW."endAt">clock_timestamp() AND NOT NEW."resultsPublished"
    AND (OLD.status='ENDED' OR OLD."endAt"<=clock_timestamp())) THEN
    -- Serialize concurrent first-event creation. The unique index is a backstop.
    PERFORM pg_advisory_xact_lock(72183,1);
    NEW."isPilot" := NEW.status IN ('UPCOMING','LIVE') AND NEW."endAt">clock_timestamp()
      AND NOT EXISTS (SELECT FROM public.hackathons WHERE "isPilot");
    IF NEW."isPilot" THEN
      IF (SELECT count(*) FROM public.registrations WHERE "hackathonId"=NEW.id)>5 THEN
        RAISE EXCEPTION 'Review existing pilot registrations' USING ERRCODE='P1003';
      END IF;
      NEW."maxRealParticipants" := 5;
      NEW."totalSlots" := 5;
    END IF;
  ELSIF NEW."isPilot" IS DISTINCT FROM OLD."isPilot" OR
    (OLD."isPilot" AND (NEW."maxRealParticipants"<>5 OR NEW."totalSlots"<>5)) THEN
    RAISE EXCEPTION 'Pilot capacity is locked' USING ERRCODE='P1003';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_pilot_event() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_pilot_event BEFORE INSERT OR UPDATE ON public.hackathons
  FOR EACH ROW EXECUTE FUNCTION public.guard_pilot_event();

-- Both existing registration RPCs already lock the event and return their own
-- business errors, including FULL_REFUND_REQUIRED. Cover direct inserts too.
CREATE FUNCTION public.check_registration_capacity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE capacity integer;
BEGIN
  IF NOT EXISTS (SELECT FROM public.users WHERE id=NEW."userId" AND role='USER') THEN
    RAISE EXCEPTION 'Participant account required' USING ERRCODE='P1005';
  END IF;
  SELECT "maxRealParticipants" INTO STRICT capacity FROM public.hackathons
    WHERE id=NEW."hackathonId" FOR UPDATE;
  IF (SELECT count(*) FROM public.registrations WHERE "hackathonId"=NEW."hackathonId") >= capacity THEN
    RAISE EXCEPTION 'Registration closed' USING ERRCODE='P1004';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_registration_capacity() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER check_registration_capacity BEFORE INSERT OR UPDATE OF "hackathonId" ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION public.check_registration_capacity();

-- No application operation needs to change owners, remove seats or erase the pilot.
REVOKE UPDATE, DELETE, TRUNCATE ON public.registrations FROM service_role;
REVOKE DELETE, TRUNCATE ON public.hackathons FROM service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
