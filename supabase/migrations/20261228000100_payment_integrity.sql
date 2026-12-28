-- EVE has only used Razorpay Test Mode. Never apply to a mixed-mode ledger.
-- Preserve the four-argument RPC contract. No live order can be fulfilled by it.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

ALTER TABLE public.registration_payment_orders
  ADD COLUMN "paymentMode" text NOT NULL DEFAULT 'test'
    CONSTRAINT eve_payment_mode CHECK ("paymentMode" IN ('test','live')),
  ALTER COLUMN "updatedAt" SET DEFAULT now(),
  ADD CONSTRAINT eve_order_amount CHECK ("amountPaise" >= 100 AND currency = 'INR') NOT VALID,
  ADD CONSTRAINT eve_order_payment_id CHECK (
    status NOT IN ('PAID','REFUND_REQUIRED','REFUNDING','REFUNDED')
    OR NULLIF(btrim("paymentId"), '') IS NOT NULL
  ) NOT VALID;

CREATE OR REPLACE FUNCTION public.complete_paid_registration(p_order_id text, p_payment_id text, p_amount integer, p_currency text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE payment_row public.registration_payment_orders%ROWTYPE; event_row public.hackathons%ROWTYPE;
  existing_registration public.registrations%ROWTYPE; new_registration public.registrations%ROWTYPE; participant_count integer;
BEGIN
  -- Null comparisons in PL/pgSQL would otherwise skip the mismatch branch.
  IF NULLIF(btrim(p_order_id), '') IS NULL OR NULLIF(btrim(p_payment_id), '') IS NULL
     OR p_amount IS NULL OR p_amount < 100 OR p_currency IS DISTINCT FROM 'INR' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_PAYMENT');
  END IF;
  SELECT * INTO payment_row FROM public.registration_payment_orders WHERE "orderId" = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_NOT_FOUND'); END IF;
  IF payment_row."paymentMode" IS DISTINCT FROM 'test' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_MODE_MISMATCH');
  END IF;
  IF payment_row."amountPaise" <> p_amount OR payment_row.currency <> p_currency THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_AMOUNT_MISMATCH'); END IF;
  IF payment_row.status = 'PAID' THEN
    IF payment_row."paymentId" IS DISTINCT FROM p_payment_id THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYMENT_MISMATCH'); END IF;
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

REVOKE ALL ON FUNCTION public.complete_paid_registration(text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_paid_registration(text,text,integer,text) TO service_role;

ALTER TABLE public.registration_payment_orders VALIDATE CONSTRAINT eve_order_amount;
ALTER TABLE public.registration_payment_orders VALIDATE CONSTRAINT eve_order_payment_id;
CREATE INDEX eve_reconcile_orders ON public.registration_payment_orders ("paymentMode", status, "updatedAt");
NOTIFY pgrst, 'reload schema';
COMMIT;
