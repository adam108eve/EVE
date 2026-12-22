import { registrationClosed } from "@/lib/hackathonTiming";
import { refundPayment } from "@/lib/razorpay";
import { dbOne, dbRpc, dbUpdate } from "@/lib/supabase-db";

export type CapturedPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

export async function completePaidRegistration(payment: CapturedPayment) {
  if (payment.status !== "captured") throw new Error("PAYMENT_NOT_CAPTURED");
  const order = await dbOne<{
    status: string; paymentId: string | null; amountPaise: number; currency: string;
    event: { status: string; endAt: string };
  }>("registration_payment_orders", { orderId: payment.order_id },
    "status,paymentId,amountPaise,currency,event:hackathons(status,endAt)");
  if (!order || order.amountPaise !== payment.amount || order.currency !== payment.currency) {
    throw new Error("PAYMENT_AMOUNT_MISMATCH");
  }
  // Replayed PAID callbacks must resolve to their registration even after closing.
  if (order.status === "CREATED" && registrationClosed(order.event)) throw new Error("ENDED");
  if (order.status.startsWith("REFUND") && order.paymentId === payment.id) throw new Error("REFUND_PENDING");
  const result = await dbRpc<{ ok: boolean; error?: string; registration?: unknown }>("complete_paid_registration", {
    p_order_id: payment.order_id,
    p_payment_id: payment.id,
    p_amount: payment.amount,
    p_currency: payment.currency,
  });
  if (!result.ok) throw new Error(result.error ?? "PAYMENT_FAILED");
  return result.registration;
}

// The webhook and browser callback may both observe the same captured payment.
export async function refundIfRequired(payment: CapturedPayment) {
  const orderId = payment.order_id;
  const [claim] = await dbUpdate("registration_payment_orders", { orderId, status: "CREATED" }, {
    status: "REFUND_REQUIRED", paymentId: payment.id, updatedAt: new Date().toISOString(),
  });
  if (!claim) {
    const current = await dbOne<{ status: string }>("registration_payment_orders", { orderId, paymentId: payment.id }, "status");
    if (!current?.status.startsWith("REFUND")) throw new Error("PAYMENT_STATE_CHANGED");
    return current.status;
  }
  try {
    const status = await refundPayment(payment.id, payment.amount);
    await dbUpdate("registration_payment_orders", { orderId, status: "REFUND_REQUIRED", paymentId: payment.id }, {
      status, updatedAt: new Date().toISOString(),
    });
    return status;
  } catch {
    console.error("Refund requires manual review.");
    return "REFUND_REQUIRED";
  }
}
