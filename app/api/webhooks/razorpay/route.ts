import { z } from "zod";
import { alertAdmin } from "@/lib/alerts";
import { boundedBody, BodyError } from "@/lib/limits";
import { syncRefund } from "@/lib/reconcilePayments";
import { NextRequest, NextResponse } from "next/server";
import { dbInsert, dbOne } from "@/lib/supabase-db";
import { requiresRefund, completePaidRegistration, refundIfRequired } from "@/lib/registrationPayments";
import { checkoutMode, verifyWebhookSignature } from "@/lib/razorpay";

export const runtime = "nodejs";

const webhookSchema = z.object({
  event: z.string().min(1).max(128),
  payload: z.object({
    refund: z.object({ entity: z.object({ payment_id: z.string().max(128) }) }).optional(),
    payment: z.object({ entity: z.object({
      id: z.string().max(128).regex(/^pay_[A-Za-z0-9]+$/),
      order_id: z.string().max(128).regex(/^order_[A-Za-z0-9]+$/).nullable(),
      amount: z.number().int().positive(), currency: z.string().length(3), status: z.string(),
    }) }).optional(),
  }).optional(),
});

export async function POST(req: NextRequest) {
  let rawBody: Buffer;
  try { rawBody = await boundedBody(req, 1024 * 1024); }
  catch (error) { return NextResponse.json({ error: "Invalid payload." }, { status: error instanceof BodyError ? error.status : 400 }); }

  const signature = req.headers.get("x-razorpay-signature");
  const eventId = req.headers.get("x-razorpay-event-id");
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!webhookSecret || !checkoutMode()) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  if (!signature || !eventId || eventId.length > 255) return NextResponse.json({ error: "Missing or invalid webhook headers." }, { status: 400 });
  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });

  let event: z.infer<typeof webhookSchema>;
  try { event = webhookSchema.parse(JSON.parse(rawBody.toString("utf8"))); }
  catch { return NextResponse.json({ error: "Invalid webhook body." }, { status: 400 }); }

  try {
    const previousEvent = await dbOne<{ eventId: string }>("razorpay_webhook_events", { eventId });
    if (previousEvent) return NextResponse.json({ received: true, duplicate: true });

    if (event.event === "refund.processed" || event.event === "refund.failed") {
      const paymentId = event.payload?.refund?.entity?.payment_id;
      if (typeof paymentId !== "string" || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
        return NextResponse.json({ error: "Invalid refund event" }, { status: 400 });
      }
      if (event.event === "refund.failed") alertAdmin("refund");
      await syncRefund(paymentId);
    }

    if (event.event === "payment.captured") {
      const payment = event.payload?.payment?.entity;
      if (!payment?.id || !payment.order_id || !Number.isInteger(payment.amount) || !payment.currency || payment.status !== "captured") {
        return NextResponse.json({ error: "Incomplete captured payment event." }, { status: 400 });
      }
      const attempt = await dbOne<{ amountPaise: number; currency: string }>("registration_payment_orders", { orderId: payment.order_id });
      if (!attempt) {
        alertAdmin("payment");
        return NextResponse.json({ error: "Order unavailable." }, { status: 503 });
      }
      if (payment.amount !== attempt.amountPaise || payment.currency !== attempt.currency) return NextResponse.json({ error: "Captured payment does not match order." }, { status: 400 });
      try { await completePaidRegistration({ ...payment, order_id: payment.order_id }); }
      catch (error) {
        if (requiresRefund(error)) {
          await refundIfRequired({ ...payment, order_id: payment.order_id });
        } else {
          throw error;
        }
      }
    }

    try {
      await dbInsert("razorpay_webhook_events", { eventId });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "23505") return NextResponse.json({ received: true, duplicate: true });
      throw error;
    }
    return NextResponse.json({ received: true });
  } catch {
    console.error("Could not process Razorpay webhook.");
    alertAdmin("payment");
    return NextResponse.json({ error: "Could not process webhook." }, { status: 500 });
  }
}
