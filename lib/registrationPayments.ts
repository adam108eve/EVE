import { dbRpc } from "@/lib/supabase-db";

export type CapturedPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

export async function completePaidRegistration(payment: CapturedPayment) {
  if (payment.status !== "captured") throw new Error("PAYMENT_NOT_CAPTURED");
  const result = await dbRpc<{ ok: boolean; error?: string; registration?: unknown }>("complete_paid_registration", {
    p_order_id: payment.order_id,
    p_payment_id: payment.id,
    p_amount: payment.amount,
    p_currency: payment.currency,
  });
  if (!result.ok) throw new Error(result.error ?? "PAYMENT_FAILED");
  return result.registration;
}
