-- Apply after 20261214000100_supabase_app_schema.sql. Existing events are preserved.
BEGIN;

ALTER TABLE public.hackathons
  ADD CONSTRAINT hackathon_window CHECK ("endAt" > "startAt") NOT VALID,
  ADD CONSTRAINT hackathon_fee CHECK ("registrationFeePaise" = 0 OR "registrationFeePaise" >= 100) NOT VALID;

-- Keep the current timestamp in submissions. Archive only the replaced timestamp.
CREATE TABLE public.submission_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "registrationId" text NOT NULL REFERENCES public.registrations(id) ON DELETE CASCADE,
  "submittedAt" timestamptz NOT NULL
);
CREATE INDEX submission_history_registration_idx ON public.submission_history ("registrationId", "submittedAt");
ALTER TABLE public.submission_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.submission_history FROM PUBLIC, anon, authenticated;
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
REVOKE ALL ON FUNCTION public.guard_submission_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_submission_version() TO service_role;
CREATE TRIGGER guard_submission_version BEFORE INSERT OR UPDATE OF "submittedAt" ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.guard_submission_version();

CREATE OR REPLACE FUNCTION public.register_for_hackathon(p_user_id text, p_hackathon_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE event_row public.hackathons%ROWTYPE; new_registration public.registrations%ROWTYPE; participant_count integer;
BEGIN
  SELECT * INTO event_row FROM public.hackathons WHERE id = p_hackathon_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF event_row.status = 'ENDED' OR event_row."endAt" <= clock_timestamp() THEN RETURN jsonb_build_object('ok', false, 'error', 'ENDED'); END IF;
  IF event_row."registrationFeePaise" > 0 THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_REQUIRED'); END IF;
  IF EXISTS (SELECT 1 FROM public.registrations WHERE "userId" = p_user_id AND "hackathonId" = p_hackathon_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REGISTERED');
  END IF;
  SELECT count(*) INTO participant_count FROM public.registrations WHERE "hackathonId" = p_hackathon_id;
  IF participant_count >= event_row."maxRealParticipants" THEN RETURN jsonb_build_object('ok', false, 'error', 'FULL'); END IF;
  INSERT INTO public.registrations("userId", "hackathonId") VALUES (p_user_id, p_hackathon_id) RETURNING * INTO new_registration;
  RETURN jsonb_build_object('ok', true, 'registration', to_jsonb(new_registration));
END $$;

CREATE OR REPLACE FUNCTION public.complete_paid_registration(p_order_id text, p_payment_id text, p_amount integer, p_currency text)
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
  IF event_row.status = 'ENDED' OR event_row."endAt" <= clock_timestamp() THEN RETURN jsonb_build_object('ok', false, 'error', 'ENDED'); END IF;
  IF EXISTS (SELECT 1 FROM public.registrations WHERE "userId" = payment_row."userId" AND "hackathonId" = payment_row."hackathonId") THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REGISTERED');
  END IF;
  SELECT count(*) INTO participant_count FROM public.registrations WHERE "hackathonId" = payment_row."hackathonId";
  IF participant_count >= event_row."maxRealParticipants" THEN RETURN jsonb_build_object('ok', false, 'error', 'FULL_REFUND_REQUIRED'); END IF;
  INSERT INTO public.registrations("userId", "hackathonId") VALUES (payment_row."userId", payment_row."hackathonId") RETURNING * INTO new_registration;
  UPDATE public.registration_payment_orders SET status = 'PAID', "paymentId" = p_payment_id, "updatedAt" = now() WHERE id = payment_row.id;
  RETURN jsonb_build_object('ok', true, 'registration', to_jsonb(new_registration));
END $$;

REVOKE ALL ON FUNCTION public.register_for_hackathon(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_paid_registration(text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_for_hackathon(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_paid_registration(text, text, integer, text) TO service_role;

COMMIT;
