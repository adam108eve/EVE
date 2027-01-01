-- Disposable database only. Do not run against live data.
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE a text; h text; u text; r text; sid text; outcome jsonb; before_rows jsonb;
BEGIN
  INSERT INTO public.users(name,email,role) VALUES ('Judge','judge@example.invalid','ADMIN') RETURNING id INTO a;
  -- The pilot has separate coverage. These multi-entry fixtures need six seats.
  INSERT INTO public.hackathons(title,description,rules,"startAt","endAt",status)
    VALUES ('Pilot','Demo','Demo',now(),now()+interval '1 hour','LIVE');
  FOR scenario IN 1..6 LOOP
    INSERT INTO public.hackathons(title,description,rules,"startAt","endAt",status,"registrationFeePaise","prizePoolPaise","maxRealParticipants")
      VALUES ('Demo','Demo','Demo',now()-interval '1 hour',now()+interval '1 hour','UPCOMING',CASE WHEN scenario=6 THEN 0 ELSE 100 END,10001,6) RETURNING id INTO h;
    IF (public.publish_human_results(h,a)->>'error') <> 'Wait for the event to end' THEN RAISE EXCEPTION 'Early publish'; END IF;
    FOR i IN 1..6 LOOP
      INSERT INTO public.users(name,email) VALUES ('User '||i,h||i||'@example.invalid') RETURNING id INTO u;
      INSERT INTO public.registrations("userId","hackathonId") VALUES (u,h) RETURNING id INTO r;
      CONTINUE WHEN i=6 OR scenario=4 OR (scenario=3 AND i>1);
      INSERT INTO public.submissions("registrationId",title,description,"zipPath","zipSize")
        VALUES (r,'Test','Test','private',42) RETURNING id INTO sid;
      IF i>1 THEN
        UPDATE public.submissions SET score=CASE WHEN scenario=2 THEN 50 WHEN scenario=5 AND i>=4 THEN 95 ELSE 100-i END WHERE id=sid;
      END IF;
      IF i>1 AND scenario<>6 THEN
        INSERT INTO public.registration_payment_orders(id,"userId","hackathonId","orderId","paymentId","amountPaise",status)
          VALUES (r,u,h,r,r,100,'PAID');
      END IF;
    END LOOP;
    BEGIN
      UPDATE public.hackathons SET "prizePoolPaise"=500 WHERE id=h;
      RAISE EXCEPTION 'Pool changed after registration';
    EXCEPTION WHEN SQLSTATE 'P1002' THEN NULL; END;
    BEGIN
      UPDATE public.hackathons SET "resultsPublished"=true WHERE id=h;
      RAISE EXCEPTION 'Direct publication';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE public.hackathons SET status='ENDED' WHERE id=h;
    IF public.publish_human_results(h,u)->>'error' IS DISTINCT FROM 'Forbidden' THEN RAISE EXCEPTION 'Wrong role'; END IF;
    outcome:=public.publish_human_results(h,a);
    IF scenario=4 THEN
      IF outcome->>'error' IS DISTINCT FROM 'No submissions' THEN RAISE EXCEPTION 'Empty event'; END IF;
      CONTINUE;
    END IF;
    IF outcome->>'error' IS DISTINCT FROM 'Check submission times and grade every submission first' THEN RAISE EXCEPTION 'Incomplete review'; END IF;
    UPDATE public.submissions SET score=CASE WHEN scenario=2 THEN 50 ELSE 99 END
      WHERE score IS NULL AND "registrationId" IN (SELECT id FROM public.registrations WHERE "hackathonId"=h);
    IF scenario<>6 THEN
    IF public.publish_human_results(h,a)->>'error' IS DISTINCT FROM 'Check test payments and prize pool' THEN RAISE EXCEPTION 'Unpaid'; END IF;
    INSERT INTO public.registration_payment_orders(id,"userId","hackathonId","orderId","paymentId","amountPaise",status)
      SELECT reg.id,reg."userId",h,reg.id,reg.id,100,'PAID' FROM public.registrations reg
      JOIN public.submissions s ON s."registrationId"=reg.id WHERE reg."hackathonId"=h ON CONFLICT DO NOTHING;
    END IF;
    outcome:=public.publish_human_results(h,a);
    IF (outcome->>'winners')::integer IS DISTINCT FROM (CASE scenario WHEN 2 THEN 5 WHEN 5 THEN 5 WHEN 3 THEN 1 ELSE 4 END)
      OR (outcome->>'ranked')::integer IS DISTINCT FROM (CASE scenario WHEN 3 THEN 1 ELSE 5 END)
      OR (SELECT sum("prizePaise") FROM public.leaderboard_entries WHERE "hackathonId"=h)<>10001
      THEN RAISE EXCEPTION 'Wrong awards %',outcome; END IF;
    IF scenario=1 AND (SELECT "prizePaise" FROM public.leaderboard_entries WHERE "hackathonId"=h AND place=1)<>2501 THEN RAISE EXCEPTION 'Rounding'; END IF;
    IF scenario=2 AND EXISTS (SELECT FROM public.leaderboard_entries WHERE "hackathonId"=h AND place<>1) THEN RAISE EXCEPTION 'Ties'; END IF;
    SELECT jsonb_agg(e ORDER BY rank) INTO before_rows FROM public.leaderboard_entries e WHERE "hackathonId"=h;
    PERFORM public.publish_human_results(h,a);
    IF before_rows IS DISTINCT FROM (SELECT jsonb_agg(e ORDER BY rank) FROM public.leaderboard_entries e WHERE "hackathonId"=h)
      THEN RAISE EXCEPTION 'Replay changed results'; END IF;
    BEGIN
      UPDATE public.submissions SET score=0 WHERE id=sid;
      RAISE EXCEPTION 'Grade changed';
    EXCEPTION WHEN SQLSTATE 'P1002' THEN NULL; END;
    BEGIN
      UPDATE public.hackathons SET "prizePoolPaise"=0 WHERE id=h;
      RAISE EXCEPTION 'Prize changed';
    EXCEPTION WHEN SQLSTATE 'P1002' THEN NULL; END;
    BEGIN
      DELETE FROM public.leaderboard_entries WHERE "hackathonId"=h;
      RAISE EXCEPTION 'Direct write';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;
ROLLBACK;
