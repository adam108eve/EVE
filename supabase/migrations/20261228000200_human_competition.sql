-- Only after 20261228000100. Do not convert historical leaderboard rows or
-- silently reinterpret old prize promises. Review those events separately.
BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.hackathons ADD COLUMN "prizePoolPaise" integer NOT NULL DEFAULT 0
  CHECK ("prizePoolPaise" BETWEEN 0 AND 100000000);
ALTER TABLE public.leaderboard_entries
  ADD COLUMN "prizePaise" integer CHECK ("prizePaise" >= 0),
  ADD COLUMN place integer CHECK (place > 0),
  ADD COLUMN "publishedAt" timestamptz,
  ADD COLUMN "publishedBy" text REFERENCES public.users(id);
CREATE UNIQUE INDEX final_registration ON public.leaderboard_entries("hackathonId","registrationId")
  WHERE "prizePaise" IS NOT NULL;

REVOKE EXECUTE ON FUNCTION public.save_leaderboard_rankings(text,jsonb) FROM service_role;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON public.leaderboard_entries FROM service_role;

-- Match eventStatus() for existing scheduled events as well as new ones.
CREATE OR REPLACE FUNCTION public.guard_submission_version()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE event_row public.hackathons%ROWTYPE;
BEGIN
  SELECT h.* INTO event_row FROM public.hackathons h
    JOIN public.registrations r ON r."hackathonId" = h.id
    WHERE r.id = NEW."registrationId" FOR SHARE OF h;
  IF NOT FOUND OR event_row."resultsPublished" OR event_row.status NOT IN ('LIVE','UPCOMING')
      OR event_row."startAt" > clock_timestamp() OR event_row."endAt" <= clock_timestamp() THEN
    RAISE EXCEPTION 'Submissions are closed' USING ERRCODE = 'P1001';
  END IF;
  NEW."submittedAt" := clock_timestamp();
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO public.submission_history ("registrationId","submittedAt")
      VALUES (OLD."registrationId",OLD."submittedAt");
  END IF;
  NEW.score := NULL;
  NEW."adminFeedback" := NULL;
  RETURN NEW;
END $$;

CREATE FUNCTION public.guard_competition_edit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'hackathons' THEN
    IF OLD."resultsPublished" OR (
      (NEW."prizePoolPaise",NEW."registrationFeePaise",NEW.rules,NEW."startAt",NEW."endAt")
        IS DISTINCT FROM
      (OLD."prizePoolPaise",OLD."registrationFeePaise",OLD.rules,OLD."startAt",OLD."endAt")
      AND (EXISTS (SELECT FROM public.registrations WHERE "hackathonId"=OLD.id)
        OR EXISTS (SELECT FROM public.registration_payment_orders WHERE "hackathonId"=OLD.id))
    ) THEN
      RAISE EXCEPTION 'Competition terms locked' USING ERRCODE='P1002';
    END IF;
  ELSE
    -- Serialize grading against publication. The event lock is held to commit.
    PERFORM h.id FROM public.hackathons h JOIN public.registrations r ON r."hackathonId"=h.id
      WHERE r.id=OLD."registrationId" AND NOT h."resultsPublished" FOR SHARE OF h;
    IF NOT FOUND THEN RAISE EXCEPTION 'Grades locked' USING ERRCODE='P1002'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_competition_edit() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER lock_event_terms BEFORE UPDATE ON public.hackathons
  FOR EACH ROW EXECUTE FUNCTION public.guard_competition_edit();
CREATE TRIGGER lock_final_grade BEFORE UPDATE OF score,"adminFeedback" ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_competition_edit();

-- The app role may edit event details, but cannot directly flip publication.
REVOKE UPDATE,INSERT ON public.hackathons FROM service_role;
GRANT INSERT(id,title,description,rules,"startAt","endAt",status,"totalSlots","maxRealParticipants",
  "registrationFeePaise","prizePoolPaise","createdAt","updatedAt") ON public.hackathons TO service_role;
GRANT UPDATE(title,description,rules,"startAt","endAt",status,"totalSlots","maxRealParticipants",
  "registrationFeePaise","prizePoolPaise","updatedAt") ON public.hackathons TO service_role;

CREATE FUNCTION public.publish_human_results(p_event text, p_admin text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE ev public.hackathons%ROWTYPE; n integer; winners integer; published_at timestamptz;
BEGIN
  PERFORM id FROM public.users WHERE id=p_admin AND role='ADMIN' FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','Forbidden'); END IF;
  SELECT * INTO ev FROM public.hackathons WHERE id=p_event FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','Event not found'); END IF;
  IF ev."resultsPublished" THEN
    IF EXISTS (SELECT FROM public.leaderboard_entries WHERE "hackathonId"=p_event AND "prizePaise" IS NOT NULL)
    THEN RETURN jsonb_build_object('resultsPublished',true); END IF;
    RETURN jsonb_build_object('error','Legacy results require review');
  END IF;
  IF ev.status <> 'ENDED' AND ev."endAt" > clock_timestamp() THEN
    RETURN jsonb_build_object('error','Wait for the event to end');
  END IF;
  IF EXISTS (SELECT FROM public.leaderboard_entries WHERE "hackathonId"=p_event) THEN
    RETURN jsonb_build_object('error','Review legacy rankings before publishing');
  END IF;
  SELECT count(*) INTO n FROM public.registrations r JOIN public.submissions s ON s."registrationId"=r.id
    WHERE r."hackathonId"=p_event;
  IF n=0 THEN RETURN jsonb_build_object('error','No submissions'); END IF;
  IF n>100 OR EXISTS (
    SELECT FROM public.registrations r JOIN public.submissions s ON s."registrationId"=r.id
    WHERE r."hackathonId"=p_event AND (s.score IS NULL OR s.score NOT BETWEEN 0 AND 100
      OR s."submittedAt" < ev."startAt" OR s."submittedAt" >= ev."endAt")
  ) THEN RETURN jsonb_build_object('error','Check submission times and grade every submission first'); END IF;
  IF ev."registrationFeePaise">0 AND (ev."prizePoolPaise"=0 OR EXISTS (
    SELECT FROM public.registrations r JOIN public.submissions s ON s."registrationId"=r.id
    WHERE r."hackathonId"=p_event AND NOT EXISTS (
      SELECT FROM public.registration_payment_orders o WHERE o."hackathonId"=p_event AND o."userId"=r."userId"
        AND o.status='PAID' AND o."paymentMode"='test' AND o."amountPaise"=ev."registrationFeePaise"
        AND o.currency='INR' AND o."paymentId" IS NOT NULL)
  )) THEN RETURN jsonb_build_object('error','Check test payments and prize pool'); END IF;
  published_at := clock_timestamp();
  WITH ranked AS (
    SELECT r.id, u.name, s.score,
      row_number() OVER (ORDER BY s.score DESC,r.id) AS pos,
      rank() OVER (ORDER BY s.score DESC) AS shared_rank
    FROM public.registrations r JOIN public.users u ON u.id=r."userId"
      JOIN public.submissions s ON s."registrationId"=r.id
    WHERE r."hackathonId"=p_event
  ), counted AS (
    SELECT *, count(*) FILTER (WHERE shared_rank <= greatest(1,n*4/5)) OVER () AS paid_count FROM ranked
  )
  INSERT INTO public.leaderboard_entries("hackathonId",rank,place,"registrationId","displayName",score,
    "isPlaceholder","prizePaise","publishedAt","publishedBy")
  SELECT p_event,pos,shared_rank,id,name,score,false,
    CASE WHEN pos>paid_count THEN 0 ELSE ev."prizePoolPaise"/paid_count +
      CASE WHEN pos<=ev."prizePoolPaise"%paid_count THEN 1 ELSE 0 END END,published_at,p_admin
  FROM counted;
  SELECT count(*) INTO winners FROM public.leaderboard_entries WHERE "hackathonId"=p_event AND "prizePaise">0;
  IF (ev."prizePoolPaise">0 AND ev."prizePoolPaise"<n) OR
    (SELECT sum("prizePaise") FROM public.leaderboard_entries WHERE "hackathonId"=p_event) <> ev."prizePoolPaise"
    THEN RAISE EXCEPTION 'Invalid prize allocation'; END IF;
  UPDATE public.hackathons SET "resultsPublished"=true,"updatedAt"=published_at WHERE id=p_event;
  RETURN jsonb_build_object('resultsPublished',true,'ranked',n,'winners',winners);
END $$;
REVOKE ALL ON FUNCTION public.publish_human_results(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_human_results(text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
