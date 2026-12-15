import { NextRequest, NextResponse } from "next/server";
import { dbInsert, dbOne, dbUpdate } from "@/lib/supabase-db";
import { completePaidRegistration, type CapturedPayment } from "@/lib/registrationPayments";
import { refundPayment, verifyWebhookSignature } from "@/lib/razorpay";

export const runtime = "nodejs";

type RazorpayEvent = {
  event?: string;
  payload?: { payment?: { entity?: CapturedPayment } };
};

async function refundIfRequired(payment: CapturedPayment) {
  await dbUpdate("registration_payment_orders", { orderId: payment.order_id }, { status: "REFUND_REQUIRED", paymentId: payment.id, updatedAt: new Date().toISOString() });
  try {
    const status = await refundPayment(payment.id, payment.amount);
    await dbUpdate("registration_payment_orders", { orderId: payment.order_id }, { status, updatedAt: new Date().toISOString() });
  } catch (error) {
    console.error("Razorpay webhook refund initiation failed; manual refund is required.", error);
  }
}

export async function POST(req: NextRequest) {
  const rawBody = Buffer.from(await req.arrayBuffer());
  if (rawBody.length > 1024 * 1024) return NextResponse.json({ error: "Payload too large." }, { status: 413 });

  const signature = req.headers.get("x-razorpay-signature");
  const eventId = req.headers.get("x-razorpay-event-id");
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  if (!signature || !eventId || eventId.length > 255) return NextResponse.json({ error: "Missing or invalid webhook headers." }, { status: 400 });
  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });

  let event: RazorpayEvent;
  try { event = JSON.parse(rawBody.toString("utf8")) as RazorpayEvent; }
  catch { return NextResponse.json({ error: "Invalid webhook body." }, { status: 400 }); }

  try {
    const previousEvent = await dbOne<{ eventId: string }>("razorpay_webhook_events", { eventId });
    if (previousEvent) return NextResponse.json({ received: true, duplicate: true });

    if (event.event === "payment.captured") {
      const payment = event.payload?.payment?.entity;
      if (!payment?.id || !payment.order_id || !Number.isInteger(payment.amount) || !payment.currency || payment.status !== "captured") {
        return NextResponse.json({ error: "Incomplete captured payment event." }, { status: 400 });
      }
      const attempt = await dbOne<{ amountPaise: number; currency: string }>("registration_payment_orders", { orderId: payment.order_id });
      if (attempt) {
        if (payment.amount !== attempt.amountPaise || payment.currency !== attempt.currency) return NextResponse.json({ error: "Captured payment does not match order." }, { status: 400 });
        try { await completePaidRegistration(payment); }
        catch (error) {
          if (error instanceof Error && ["FULL_REFUND_REQUIRED", "FEE_CHANGED", "ENDED", "ALREADY_REGISTERED"].includes(error.message)) {
            await refundIfRequired(payment);
          } else {
            throw error;
          }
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
  } catch (error) {
    console.error("Could not process Razorpay webhook.", error);
    return NextResponse.json({ error: "Could not process webhook." }, { status: 500 });
  }
}
