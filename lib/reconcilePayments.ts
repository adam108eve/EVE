import "server-only";
import { dbOne, dbSelect, dbUpdate } from "./supabase-db";
import { checkoutMode, razorpayRequest, RazorpayResponseError } from "./razorpay";
import {
  type CapturedPayment, completePaidRegistration, ORDER_TTL, refundIfRequired,
  requiresRefund, submitRefund, testOrder,
} from "./registrationPayments";

type Order = {
  orderId: string; paymentId: string | null; amountPaise: number; currency: string;
  status: string; createdAt: string; updatedAt: string; paymentMode?: string;
};
type Payment = CapturedPayment & { amount_refunded: number; refund_status: string | null };
type Refund = { payment_id: string; status: string; currency: string; amount: number };
type List<T> = { items: T[]; count: number };

function matches(row: Order, payment: Payment) {
  return payment.order_id === row.orderId && payment.amount === row.amountPaise &&
    payment.currency === row.currency && /^pay_[A-Za-z0-9]+$/.test(payment.id);
}

async function transition(row: Order, status: string) {
  // Optimistic lock protects simultaneous callbacks, scheduled checks and manual runs.
  const rows = await dbUpdate("registration_payment_orders", {
    orderId: row.orderId, paymentId: row.paymentId, status: row.status, updatedAt: row.updatedAt,
    paymentMode: "test",
  }, { status, updatedAt: new Date().toISOString() });
  return rows.length === 1;
}

async function checkRefund(row: Order, retry: boolean) {
  if (!row.paymentId || !/^pay_[A-Za-z0-9]+$/.test(row.paymentId)) return "review";
  const path = "/payments/" + row.paymentId;
  const payment = await razorpayRequest<Payment>(path);
  if (payment.id !== row.paymentId || !matches(row, payment)) return "review";
  const untouched = payment.status === "captured" && payment.amount_refunded === 0 && payment.refund_status === null;
  if (!untouched && !(payment.status === "refunded" && payment.amount_refunded === payment.amount &&
      payment.refund_status === "full")) return "review";
  const refunds = await razorpayRequest<List<Refund>>(path + "/refunds");
  if (!Array.isArray(refunds.items) || refunds.count !== refunds.items.length) return "review";
  if (refunds.items.length) {
    if (refunds.items.length !== 1) return "review";
    const refund = refunds.items[0];
    if (refund.payment_id !== row.paymentId || refund.amount !== row.amountPaise || refund.currency !== "INR") return "review";
    if (refund.status === "processed") return await transition(row, "REFUNDED") ? "refunded" : "changed";
    if (refund.status !== "pending") return "review";
    await transition(row, "REFUNDING");
    return "pending";
  }
  if (!untouched || row.status === "REFUNDING") return "review";
  // Never resubmit an acknowledged refund or a partial/failed refund.
  if (!retry || row.status !== "REFUND_REQUIRED" || Date.now() - Date.parse(row.updatedAt) < 300000) return "pending";
  if (!await transition(row, "REFUND_REQUIRED")) return "changed";
  const result = await submitRefund(payment);
  return result === "REFUNDED" ? "refunded" : result === "REFUNDING" ? "pending" : "review";
}

export async function reconcileOrder(row: Order, retry = true) {
  if (!testOrder(row) || !/^order_[A-Za-z0-9]+$/.test(row.orderId) || row.currency !== "INR" ||
      !Number.isSafeInteger(row.amountPaise) || row.amountPaise < 100) return "review";
  if (["REFUND_REQUIRED", "REFUNDING"].includes(row.status)) return checkRefund(row, retry);
  if (row.status !== "CREATED" || row.paymentId || !(Date.parse(row.createdAt) <= Date.now() - ORDER_TTL)) return "skipped";
  const path = "/orders/" + row.orderId;
  const order = await razorpayRequest<{ id: string; status: string; currency: string; amount: number; amount_paid: number }>(path);
  if (order.id !== row.orderId || order.amount !== row.amountPaise || order.currency !== row.currency) return "review";
  const attempts = await razorpayRequest<List<Payment>>(path + "/payments");
  if (!Array.isArray(attempts.items) || attempts.count !== attempts.items.length ||
      attempts.items.some(p => !matches(row, p))) return "review";
  const captured = attempts.items.filter(p => p.status === "captured");
  if (captured.length === 1 && order.status === "paid" && order.amount_paid === row.amountPaise &&
      captured[0].amount_refunded === 0 && captured[0].refund_status === null) {
    try {
      await completePaidRegistration(captured[0]);
      return "registered";
    } catch (error) {
      if (!requiresRefund(error)) throw error;
      const state = await refundIfRequired(captured[0]);
      return state === "REFUNDED" ? "refunded" : state === "REFUNDING" ? "pending" : "review";
    }
  }
  if (order.amount_paid === 0 && ["created", "attempted"].includes(order.status) &&
      attempts.items.every(p => p.status === "failed")) {
    // Only close our local attempt. A late capture still follows the signed refund path.
    return await transition(row, "FAILED") ? "closedUnpaid" : "changed";
  }
  return "review";
}

export async function syncRefund(paymentId: string) {
  const row = await dbOne<Order>("registration_payment_orders", { paymentId });
  if (row && ["REFUND_REQUIRED","REFUNDING"].includes(row.status)) await reconcileOrder(row, false);
}

export async function reconcilePayments() {
  if (checkoutMode() !== "test") throw new Error("Test mode required");
  const outcomes: Record<string, number> = {};
  for (const status of ["REFUND_REQUIRED","REFUNDING","CREATED"]) {
    const rows = await dbSelect<Order>("registration_payment_orders", {
      paymentMode: "eq.test", status: "eq." + status, order: "updatedAt.asc,id.asc", limit: "21",
      ...(status === "CREATED" ? { createdAt: "lte." + new Date(Date.now() - ORDER_TTL).toISOString() } : {}),
    });
    if (rows.length > 20) {
      outcomes.backlog = (outcomes.backlog ?? 0) + 1;
      rows.pop();
    }
    for (let i = 0; i < rows.length; i += 4) {
      await Promise.all(rows.slice(i,i+4).map(async row => {
        const result = await reconcileOrder(row).catch((error: unknown) => {
          if (error instanceof RazorpayResponseError) {
            const key = "providerHttp" + error.status;
            outcomes[key] = (outcomes[key] ?? 0) + 1;
          }
          return "error";
        });
        // Rotate unresolved rows to avoid starving later attempts. Never overwrite
        // a concurrent callback or extend the retry delay for fresh claims.
        if (["review", "error", "pending"].includes(result) && Date.now() - Date.parse(row.updatedAt) >= 300000) {
          await transition(row, row.status);
        }
        outcomes[result] = (outcomes[result] ?? 0) + 1;
      }));
    }
  }
  return outcomes;
}
