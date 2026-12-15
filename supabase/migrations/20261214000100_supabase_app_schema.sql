DO $$ BEGIN
  CREATE TYPE public."RegistrationPaymentStatus" AS ENUM ('CREATED', 'PAID', 'FAILED', 'REFUND_REQUIRED', 'REFUNDING', 'REFUNDED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.users (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "authUserId" text UNIQUE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  "passwordHash" text,
  role text NOT NULL DEFAULT 'USER',
  college text,
  "createdAt" timestamptz(6) NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.hackathons (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title text NOT NULL,
  description text NOT NULL,
  rules text NOT NULL,
  "startAt" timestamptz(6) NOT NULL,
  "endAt" timestamptz(6) NOT NULL,
  status text NOT NULL DEFAULT 'UPCOMING',
  "totalSlots" integer NOT NULL DEFAULT 100,
  "maxRealParticipants" integer NOT NULL DEFAULT 5,
  "registrationFeePaise" integer NOT NULL DEFAULT 0,
  "resultsPublished" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz(6) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(6) NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.registrations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "userId" text NOT NULL REFERENCES public.users(id),
  "hackathonId" text NOT NULL REFERENCES public.hackathons(id),
  "createdAt" timestamptz(6) NOT NULL DEFAULT now(),
  UNIQUE ("userId", "hackathonId")
);
CREATE TABLE IF NOT EXISTS public.submissions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "registrationId" text NOT NULL UNIQUE REFERENCES public.registrations(id),
  title text NOT NULL,
  description text NOT NULL,
  "repoUrl" text,
  "zipPath" text NOT NULL,
  "zipSize" integer NOT NULL,
  "submittedAt" timestamptz(6) NOT NULL DEFAULT now(),
  score double precision,
  "adminFeedback" text
);
CREATE TABLE IF NOT EXISTS public.leaderboard_entries (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "hackathonId" text NOT NULL REFERENCES public.hackathons(id),
  rank integer NOT NULL,
  "registrationId" text REFERENCES public.registrations(id) ON DELETE SET NULL,
  "displayName" text NOT NULL,
  score double precision NOT NULL,
  "isPlaceholder" boolean NOT NULL DEFAULT false,
  UNIQUE ("hackathonId", rank)
);
CREATE TABLE IF NOT EXISTS public.announcements (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "hackathonId" text REFERENCES public.hackathons(id),
  title text NOT NULL,
  body text NOT NULL,
  "createdAt" timestamptz(6) NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.rate_limit_counters (
  key text PRIMARY KEY,
  count integer NOT NULL,
  reset_at timestamptz(6) NOT NULL
);
CREATE TABLE IF NOT EXISTS public.registration_payment_orders (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES public.users(id),
  "hackathonId" text NOT NULL REFERENCES public.hackathons(id),
  "orderId" text NOT NULL UNIQUE,
  "paymentId" text UNIQUE,
  "amountPaise" integer NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  status public."RegistrationPaymentStatus" NOT NULL DEFAULT 'CREATED',
  "createdAt" timestamptz(6) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(6) NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events (
  "eventId" text PRIMARY KEY,
  "createdAt" timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS registrations_hackathon_idx ON public.registrations ("hackathonId");
CREATE INDEX IF NOT EXISTS leaderboard_hackathon_rank_idx ON public.leaderboard_entries ("hackathonId", rank);
CREATE INDEX IF NOT EXISTS announcements_created_idx ON public.announcements ("createdAt" DESC);
CREATE INDEX IF NOT EXISTS rate_limit_counters_reset_at_idx ON public.rate_limit_counters (reset_at);
CREATE INDEX IF NOT EXISTS registration_payment_orders_userId_hackathonId_createdAt_idx ON public.registration_payment_orders ("userId", "hackathonId", "createdAt");

DO $$ BEGIN
  ALTER TABLE public.hackathons ADD CONSTRAINT hackathons_registration_fee_nonnegative CHECK ("registrationFeePaise" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE public.registration_payment_orders ADD CONSTRAINT registration_payment_orders_amount_valid CHECK ("amountPaise" BETWEEN 100 AND 100000000);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE public.registration_payment_orders ADD CONSTRAINT registration_payment_orders_currency_inr CHECK (currency = 'INR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hackathons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leaderboard_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.razorpay_webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.users, public.hackathons, public.registrations, public.submissions,
  public.leaderboard_entries, public.announcements, public.rate_limit_counters,
  public.registration_payment_orders, public.razorpay_webhook_events FROM anon, authenticated;
GRANT ALL ON TABLE public.users, public.hackathons, public.registrations, public.submissions,
  public.leaderboard_entries, public.announcements, public.rate_limit_counters,
  public.registration_payment_orders, public.razorpay_webhook_events TO service_role;

DROP FUNCTION IF EXISTS public.consume_rate_limit(text, integer);
CREATE FUNCTION public.consume_rate_limit(p_key text, p_window_ms integer)
RETURNS integer LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE result_count integer;
BEGIN
  IF p_window_ms < 1 OR p_window_ms > 86400000 THEN RAISE EXCEPTION 'invalid window'; END IF;
  INSERT INTO public.rate_limit_counters(key, count, reset_at)
  VALUES (p_key, 1, now() + (p_window_ms * interval '1 millisecond'))
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN rate_limit_counters.reset_at <= now() THEN 1 ELSE rate_limit_counters.count + 1 END,
    reset_at = CASE WHEN rate_limit_counters.reset_at <= now() THEN now() + (p_window_ms * interval '1 millisecond') ELSE rate_limit_counters.reset_at END
  RETURNING count INTO result_count;
  RETURN result_count;
END $$;

DROP FUNCTION IF EXISTS public.register_for_hackathon(text, text);
CREATE FUNCTION public.register_for_hackathon(p_user_id text, p_hackathon_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE event_row public.hackathons%ROWTYPE; new_registration public.registrations%ROWTYPE; participant_count integer;
BEGIN
  SELECT * INTO event_row FROM public.hackathons WHERE id = p_hackathon_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF event_row.status = 'ENDED' THEN RETURN jsonb_build_object('ok', false, 'error', 'ENDED'); END IF;
  IF event_row."registrationFeePaise" > 0 THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_REQUIRED'); END IF;
  IF EXISTS (SELECT 1 FROM public.registrations WHERE "userId" = p_user_id AND "hackathonId" = p_hackathon_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REGISTERED');
  END IF;
  SELECT count(*) INTO participant_count FROM public.registrations WHERE "hackathonId" = p_hackathon_id;
  IF participant_count >= event_row."maxRealParticipants" THEN RETURN jsonb_build_object('ok', false, 'error', 'FULL'); END IF;
  INSERT INTO public.registrations("userId", "hackathonId") VALUES (p_user_id, p_hackathon_id) RETURNING * INTO new_registration;
  RETURN jsonb_build_object('ok', true, 'registration', to_jsonb(new_registration));
END $$;

DROP FUNCTION IF EXISTS public.complete_paid_registration(text, text, integer, text);
CREATE FUNCTION public.complete_paid_registration(p_order_id text, p_payment_id text, p_amount integer, p_currency text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE payment_row public.registration_payment_orders%ROWTYPE; event_row public.hackathons%ROWTYPE;
  existing_registration public.registrations%ROWTYPE; new_registration public.registrations%ROWTYPE; participant_count integer;
BEGIN
  SELECT * INTO payment_row FROM public.registration_payment_orders WHERE "orderId" = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_NOT_FOUND'); END IF;
  IF payment_row."amountPaise" <> p_amount OR payment_row.currency <> p_currency THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_AMOUNT_MISMATCH'); END IF;
  IF payment_row.status = 'PAID' THEN
    IF payment_row."paymentId" <> p_payment_id THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_MISMATCH'); END IF;
    SELECT * INTO existing_registration FROM public.registrations WHERE "userId" = payment_row."userId" AND "hackathonId" = payment_row."hackathonId";
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'REGISTRATION_NOT_FOUND'); END IF;
    RETURN jsonb_build_object('ok', true, 'registration', to_jsonb(existing_registration));
  END IF;
  IF payment_row.status <> 'CREATED' THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_NOT_OPEN'); END IF;
  SELECT * INTO event_row FROM public.hackathons WHERE id = payment_row."hackathonId" FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF event_row."registrationFeePaise" <> payment_row."amountPaise" THEN RETURN jsonb_build_object('ok', false, 'error', 'FEE_CHANGED'); END IF;
  IF event_row.status = 'ENDED' THEN RETURN jsonb_build_object('ok', false, 'error', 'ENDED'); END IF;
  IF EXISTS (SELECT 1 FROM public.registrations WHERE "userId" = payment_row."userId" AND "hackathonId" = payment_row."hackathonId") THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REGISTERED');
  END IF;
  SELECT count(*) INTO participant_count FROM public.registrations WHERE "hackathonId" = payment_row."hackathonId";
  IF participant_count >= event_row."maxRealParticipants" THEN RETURN jsonb_build_object('ok', false, 'error', 'FULL_REFUND_REQUIRED'); END IF;
  INSERT INTO public.registrations("userId", "hackathonId") VALUES (payment_row."userId", payment_row."hackathonId") RETURNING * INTO new_registration;
  UPDATE public.registration_payment_orders SET status = 'PAID', "paymentId" = p_payment_id, "updatedAt" = now() WHERE id = payment_row.id;
  RETURN jsonb_build_object('ok', true, 'registration', to_jsonb(new_registration));
END $$;

DROP FUNCTION IF EXISTS public.save_leaderboard_rankings(text, jsonb);
CREATE FUNCTION public.save_leaderboard_rankings(p_hackathon_id text, p_assignments jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE assignment jsonb; expected_count integer; valid_count integer;
BEGIN
  IF jsonb_typeof(p_assignments) <> 'array' THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_ASSIGNMENTS'); END IF;
  SELECT count(*) INTO expected_count FROM jsonb_array_elements(p_assignments);
  SELECT count(DISTINCT item->>'registrationId') INTO valid_count FROM jsonb_array_elements(p_assignments) item;
  IF expected_count <> valid_count THEN RETURN jsonb_build_object('ok', false, 'error', 'DUPLICATE_REGISTRATION'); END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_assignments) item
    WHERE NOT EXISTS (SELECT 1 FROM public.registrations r WHERE r.id = item->>'registrationId' AND r."hackathonId" = p_hackathon_id)
  ) THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_REGISTRATION'); END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_assignments) a GROUP BY (a->>'rank')::integer HAVING count(*) > 1) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DUPLICATE_RANK');
  END IF;
  DELETE FROM public.leaderboard_entries e
  WHERE e."hackathonId" = p_hackathon_id
    AND e."registrationId" IN (SELECT item->>'registrationId' FROM jsonb_array_elements(p_assignments) item)
    AND e.rank NOT IN (SELECT (item->>'rank')::integer FROM jsonb_array_elements(p_assignments) item);
  FOR assignment IN SELECT value FROM jsonb_array_elements(p_assignments) LOOP
    INSERT INTO public.leaderboard_entries("hackathonId", rank, "registrationId", "displayName", score)
    VALUES (p_hackathon_id, (assignment->>'rank')::integer, assignment->>'registrationId', assignment->>'displayName', (assignment->>'score')::double precision)
    ON CONFLICT ("hackathonId", rank) DO UPDATE SET
      "registrationId" = EXCLUDED."registrationId", "displayName" = EXCLUDED."displayName", score = EXCLUDED.score, "isPlaceholder" = false;
  END LOOP;
  RETURN jsonb_build_object('ok', true);
END $$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_for_hackathon(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_paid_registration(text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_leaderboard_rankings(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.register_for_hackathon(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_paid_registration(text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_leaderboard_rankings(text, jsonb) TO service_role;
