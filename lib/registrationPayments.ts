import { registrationClosed } from "@/lib/hackathonTiming";
import { checkoutMode, refundPayment } from "@/lib/razorpay";
import { dbOne, dbRpc, dbUpdate } from "@/lib/supabase-db";

export type CapturedPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

export const ORDER_TTL = 60 * 60 * 1000;

// Before the migration, EVE has only test orders. Never permit a live key
// or a row marked live, even during rolling deployments.
export function testOrder(row: { paymentMode?: string }) {
  return checkoutMode() === "test" && (row.paymentMode === "test" || row.paymentMode === undefined);
}

export function requiresRefund(error: unknown) {
  return error instanceof Error && ["REFUND_PENDING", "FULL_REFUND_REQUIRED", "FEE_CHANGED", "ENDED", "ALREADY_REGISTERED", "EXPIRED_ORDER"].includes(error.message);
}

export async function completePaidRegistration(payment: CapturedPayment) {
  if (!/^pay_[A-Za-z0-9]+$/.test(payment.id) || !/^order_[A-Za-z0-9]+$/.test(payment.order_id) ||
      !Number.isSafeInteger(payment.amount) || payment.amount < 100 || payment.currency !== "INR") {
    throw new Error("INVALID_PAYMENT");
  }
  if (payment.status !== "captured") throw new Error("PAYMENT_NOT_CAPTURED");
  const order = await dbOne<{
    paymentMode?: string; status: string; paymentId: string | null; amountPaise: number; currency: string;
    event: { status: string; endAt: string };
  }>("registration_payment_orders", { orderId: payment.order_id },
    "*,event:hackathons(status,endAt,isPilot)");
  if (!order || order.amountPaise !== payment.amount || order.currency !== payment.currency) {
    throw new Error("PAYMENT_AMOUNT_MISMATCH");
  }
  if (!testOrder(order)) throw new Error("PAYMENT_MODE_MISMATCH");
  if (order.status === "FAILED" && !order.paymentId) throw new Error("EXPIRED_ORDER");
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
  const row = await dbOne<{ paymentMode?: string; amountPaise: number; currency: string; status: string }>(
    "registration_payment_orders", { orderId });
  if (!row || !testOrder(row) || row.amountPaise !== payment.amount || row.currency !== payment.currency ||
      payment.status !== "captured") throw new Error("PAYMENT_MISMATCH");
  const [claim] = await dbUpdate("registration_payment_orders", {
    orderId, status: "in.(CREATED,FAILED)", paymentId: null,
    ...(row.paymentMode ? { paymentMode: "test" } : {}),
  }, {
    status: "REFUND_REQUIRED", paymentId: payment.id, updatedAt: new Date().toISOString(),
  });
  if (!claim) {
    const current = await dbOne<{ status: string }>("registration_payment_orders", { orderId, paymentId: payment.id }, "status");
    if (!current?.status.startsWith("REFUND")) throw new Error("PAYMENT_STATE_CHANGED");
    return current.status;
  }
  return submitRefund(payment);
}

export async function submitRefund(payment: CapturedPayment) {
  const orderId = payment.order_id;
  try {
    const status = await refundPayment(payment.id, payment.amount);
    const updated = await dbUpdate("registration_payment_orders", { orderId, status: "REFUND_REQUIRED", paymentId: payment.id }, {
      status, updatedAt: new Date().toISOString(),
    });
    if (!updated.length) throw new Error("REFUND_STATE_CHANGED");
    return status;
  } catch {
    console.error("Refund requires manual review.");
    return "REFUND_REQUIRED";
  }
}
