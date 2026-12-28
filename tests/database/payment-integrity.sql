-- Disposable local database only. Fixtures roll back.
BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE result jsonb; u text; h text; o text := gen_random_uuid()::text;
BEGIN
  INSERT INTO public.users(name,email) VALUES ('Synthetic', o || '@example.invalid') RETURNING id INTO u;
  INSERT INTO public.hackathons(title,description,rules,"startAt","endAt","registrationFeePaise")
    VALUES ('Local test','test','test',now()-interval '1 hour',now()+interval '1 hour',10000) RETURNING id INTO h;
  INSERT INTO public.registration_payment_orders(id,"userId","hackathonId","orderId","amountPaise")
    VALUES (o,u,h,o,10000);
  UPDATE public.registration_payment_orders SET "paymentMode"='live' WHERE id=o;
  result := public.complete_paid_registration(o,'p_'||o,10000,'INR');
  IF result->>'error' IS DISTINCT FROM 'PAYMENT_MODE_MISMATCH' THEN RAISE EXCEPTION 'Cross-mode payment'; END IF;
  UPDATE public.registration_payment_orders SET "paymentMode"='test' WHERE id=o;
  FOREACH result IN ARRAY ARRAY[
    public.complete_paid_registration(o,NULL,10000,'INR'),
    public.complete_paid_registration(o,' ',10000,'INR'),
    public.complete_paid_registration(o,'p',NULL,'INR'),
    public.complete_paid_registration(o,'p',10000,NULL),
    public.complete_paid_registration(o,'p',9999,'INR'),
    public.complete_paid_registration(o,'p',10000,'USD')
  ] LOOP
    IF result->>'ok' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Invalid payment accepted'; END IF;
  END LOOP;
  IF EXISTS (SELECT FROM public.registrations WHERE "hackathonId"=h) THEN RAISE EXCEPTION 'Unexpected seat'; END IF;
  BEGIN
    UPDATE public.registration_payment_orders SET status='PAID' WHERE id=o;
    RAISE EXCEPTION 'Missing payment ID accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  FOR attempt IN 1..2 LOOP
    result := public.complete_paid_registration(o,'p_'||o,10000,'INR');
    IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Valid capture or replay rejected'; END IF;
  END LOOP;
  IF (SELECT count(*) FROM public.registrations WHERE "hackathonId"=h) <> 1 THEN RAISE EXCEPTION 'Seat mismatch'; END IF;
END $$;
ROLLBACK;
