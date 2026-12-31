-- Disposable database only. No persistent fixtures.
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE h text; later text; u text; o text; result jsonb;
BEGIN
  INSERT INTO public.hackathons(title,description,rules,"startAt","endAt","registrationFeePaise","maxRealParticipants","prizePoolPaise")
    VALUES ('Pilot','test','test',now(),now()+interval '1 day',10000,40,40000) RETURNING id INTO h;
  IF NOT EXISTS (SELECT FROM public.hackathons WHERE id=h AND "isPilot" AND "maxRealParticipants"=5 AND "totalSlots"=5)
    THEN RAISE EXCEPTION 'Pilot missing'; END IF;
  BEGIN
    UPDATE public.hackathons SET "maxRealParticipants"=6 WHERE id=h;
    RAISE EXCEPTION 'Unlocked cap';
  EXCEPTION WHEN SQLSTATE 'P1003' THEN NULL;
  END;
  INSERT INTO public.hackathons(title,description,rules,"startAt","endAt","maxRealParticipants")
    VALUES ('Later','test','test',now(),now()+interval '2 days',7) RETURNING id INTO later;
  IF NOT EXISTS (SELECT FROM public.hackathons WHERE id=later AND NOT "isPilot" AND "maxRealParticipants"=7)
    THEN RAISE EXCEPTION 'Later limit changed'; END IF;
  INSERT INTO public.users(name,email,role) VALUES ('Judge','pilotjudge@example.invalid','ADMIN') RETURNING id INTO u;
  BEGIN
    INSERT INTO public.registrations("userId","hackathonId") VALUES(u,h);
    RAISE EXCEPTION 'Admin entered';
  EXCEPTION WHEN SQLSTATE 'P1005' THEN NULL;
  END;
  FOR n IN 1..6 LOOP
    o := gen_random_uuid()::text;
    INSERT INTO public.users(name,email) VALUES ('Test',o||'@example.invalid') RETURNING id INTO u;
    INSERT INTO public.registration_payment_orders(id,"userId","hackathonId","orderId","amountPaise") VALUES (o,u,h,o,10000);
    FOR retry IN 1..2 LOOP
      result := public.complete_paid_registration(o,'pay_'||o,10000,'INR');
      IF n<=5 AND result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Missing registration %',result; END IF;
      IF n=6 AND result->>'error' IS DISTINCT FROM 'FULL_REFUND_REQUIRED' THEN RAISE EXCEPTION 'Unexpected overflow %',result; END IF;
    END LOOP;
    result := public.register_for_hackathon(u,later);
    IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Later registration failed %',result; END IF;
  END LOOP;
  BEGIN
    INSERT INTO public.registrations("userId","hackathonId") VALUES(u,h);
    RAISE EXCEPTION 'Direct overbooking';
  EXCEPTION WHEN SQLSTATE 'P1004' THEN NULL;
  END;
  IF (SELECT count(*) FROM public.registrations WHERE "hackathonId"=h)<>5 THEN RAISE EXCEPTION 'Wrong count'; END IF;
  IF has_table_privilege('authenticated','public.registrations','SELECT') OR
     has_table_privilege('anon','public.leaderboard_entries','SELECT') OR
     has_table_privilege('service_role','public.registrations','DELETE') THEN RAISE EXCEPTION 'Unexpected privilege'; END IF;
END $$;
ROLLBACK;
