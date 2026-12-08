import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { refundPayment, verifyWebhookSignature } from "@/lib/razorpay";

export const runtime = "nodejs";

type CapturedPayment = { id: string; order_id: string; amount: number; currency: string; status: string };
type RazorpayEvent = {
  event?: string;
  payload?: { payment?: { entity?: CapturedPayment } };
};

export async function POST(req: NextRequest) {
  const rawBody = Buffer.from(await req.arrayBuffer());
  if (rawBody.length > 1024 * 1024) return NextResponse.json({ error: "Payload too large." }, { status: 413 });

  const signature = req.headers.get("x-razorpay-signature");
  const eventId = req.headers.get("x-razorpay-event-id");
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  if (!signature || !eventId || eventId.length > 255) return NextResponse.json({ error: "Missing or invalid webhook headers." }, { status: 400 });
  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  let event: RazorpayEvent;
  try {
    event = JSON.parse(rawBody.toString("utf8")) as RazorpayEvent;
  } catch {
    return NextResponse.json({ error: "Invalid webhook body." }, { status: 400 });
  }

  const supabase = supabaseAdmin();
  const { data: previousEvent, error: eventLookupError } = await supabase.from("razorpay_webhook_events")
    .select("eventId").eq("eventId", eventId).maybeSingle();
  if (eventLookupError) return NextResponse.json({ error: "Could not check webhook event." }, { status: 500 });
  if (previousEvent) return NextResponse.json({ received: true, duplicate: true });

  if (event.event === "payment.captured") {
    const payment = event.payload?.payment?.entity;
    if (!payment?.id || !payment.order_id || !Number.isInteger(payment.amount) || !payment.currency) {
      return NextResponse.json({ error: "Incomplete captured payment event." }, { status: 400 });
    }

    const { data: attempt, error: attemptError } = await supabase.from("registration_payment_orders").select("*")
      .eq("orderId", payment.order_id).maybeSingle();
    if (attemptError) return NextResponse.json({ error: "Could not load payment order." }, { status: 500 });
    if (attempt) {
      if (payment.amount !== attempt.amountPaise || payment.currency !== attempt.currency || payment.status !== "captured") {
        return NextResponse.json({ error: "Captured payment does not match order." }, { status: 400 });
      }
      const { error: completionError } = await supabase.rpc("complete_hackathon_payment", {
        p_order_id: attempt.orderId,
        p_payment_id: payment.id,
        p_amount_paise: payment.amount,
        p_currency: payment.currency,
      });
      if (completionError) {
        if (completionError.message.includes("FULL_REFUND_REQUIRED") || completionError.message.includes("FEE_CHANGED")) {
          await supabase.from("registration_payment_orders").update({ status: "REFUND_REQUIRED", updatedAt: new Date().toISOString() }).eq("orderId", attempt.orderId);
          try {
            const refundStatus = await refundPayment(payment.id, payment.amount);
            await supabase.from("registration_payment_orders").update({ status: refundStatus, updatedAt: new Date().toISOString() }).eq("orderId", attempt.orderId);
          } catch (error) {
            console.error("Razorpay webhook refund initiation failed; manual refund is required.", error);
          }
        } else {
          throw completionError;
        }
      }
    }
  }

  const { error: eventInsertError } = await supabase.from("razorpay_webhook_events").insert({ eventId });
  if (eventInsertError && eventInsertError.code !== "23505") {
    console.error("Could not persist Razorpay webhook event.", eventInsertError);
    return NextResponse.json({ error: "Could not persist webhook event." }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
