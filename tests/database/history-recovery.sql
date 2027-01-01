BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE u text; h text; r text; t timestamptz;
BEGIN
INSERT INTO public.users(name,email) VALUES ('Probe',gen_random_uuid()::text||'@example.invalid') RETURNING id INTO u;
INSERT INTO public.hackathons(title,description,rules,"startAt","endAt",status) VALUES ('Probe','probe','probe',now()-interval '1 hour',now()+interval '1 hour','LIVE') RETURNING id INTO h;
INSERT INTO public.registrations("userId","hackathonId") VALUES (u,h) RETURNING id INTO r;
INSERT INTO public.submissions("registrationId",title,description,"zipPath","zipSize") VALUES (r,'probe','probe','probe.zip',1) RETURNING "submittedAt" INTO t;
UPDATE public.submissions SET score=77,"adminFeedback"='old' WHERE "registrationId"=r;
UPDATE public.submissions SET "submittedAt"=now() WHERE "registrationId"=r;
IF (SELECT count(*) FROM public.submission_history WHERE "registrationId"=r AND "submittedAt"=t)<>1 OR EXISTS(SELECT FROM public.submissions WHERE "registrationId"=r AND (score IS NOT NULL OR "adminFeedback" IS NOT NULL)) THEN RAISE EXCEPTION 'history or score'; END IF;
UPDATE public.hackathons SET status='ENDED' WHERE id=h;
BEGIN
UPDATE public.submissions SET "submittedAt"=now() WHERE "registrationId"=r;
RAISE EXCEPTION 'closed event accepted';
EXCEPTION WHEN SQLSTATE 'P1001' THEN NULL;
END;
END $$;
ROLLBACK;
