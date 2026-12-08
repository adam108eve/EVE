import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { getRazorpayConfig, razorpayRequest, refundPayment, verifyCheckoutSignature } from "@/lib/razorpay";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";

const callbackSchema = z.object({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
});

type RazorpayPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

async function refundIfRequired(paymentId: string, amountPaise: number, orderId: string) {
  const supabase = supabaseAdmin();
  await supabase.from("registration_payment_orders").update({ status: "REFUND_REQUIRED", updatedAt: new Date().toISOString() }).eq("orderId", orderId);
  try {
    const status = await refundPayment(paymentId, amountPaise);
    await supabase.from("registration_payment_orders").update({ status, updatedAt: new Date().toISOString() }).eq("orderId", orderId);
    return status;
  } catch (error) {
    console.error("Razorpay refund initiation failed; manual refund is required.", error);
    return "REFUND_REQUIRED" as const;
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  try {
    const { id: hackathonId } = await params;
    const parsed = callbackSchema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid payment response." }, { status: 400 });
    const callback = parsed.data;
    const supabase = supabaseAdmin();
    const { data: attempt, error: attemptError } = await supabase.from("registration_payment_orders").select("*")
      .eq("orderId", callback.razorpay_order_id).eq("hackathonId", hackathonId).eq("userId", session.sub).maybeSingle();
    if (attemptError) throw attemptError;
    if (!attempt) return NextResponse.json({ error: "Payment order not found." }, { status: 404 });

    const { keySecret } = getRazorpayConfig();
    if (!verifyCheckoutSignature(attempt.orderId, callback.razorpay_payment_id, callback.razorpay_signature, keySecret)) {
      return NextResponse.json({ error: "Payment signature is invalid." }, { status: 400 });
    }

    const payment = await razorpayRequest<RazorpayPayment>(`/payments/${encodeURIComponent(callback.razorpay_payment_id)}`);
    if (payment.order_id !== attempt.orderId || payment.amount !== attempt.amountPaise || payment.currency !== attempt.currency) {
      return NextResponse.json({ error: "Payment details do not match the order." }, { status: 400 });
    }
    if (payment.status !== "captured") {
      return NextResponse.json({ error: "Payment has not been captured yet. Check again shortly." }, { status: 409 });
    }

    const { data: registration, error: completionError } = await supabase.rpc("complete_hackathon_payment", {
      p_order_id: attempt.orderId,
      p_payment_id: payment.id,
      p_amount_paise: payment.amount,
      p_currency: payment.currency,
    });
    if (completionError) {
      if (completionError.message.includes("FULL_REFUND_REQUIRED") || completionError.message.includes("FEE_CHANGED")) {
        const refundStatus = await refundIfRequired(payment.id, payment.amount, attempt.orderId);
        return NextResponse.json({
          error: refundStatus === "REFUND_REQUIRED"
            ? "Payment succeeded, but the registration could not be completed. Contact the organizer to arrange a refund."
            : "Payment succeeded, but no seat was available. A refund has been initiated.",
        }, { status: 409 });
      }
      throw completionError;
    }
    return NextResponse.json({ registration });
  } catch (error) {
    if (error instanceof Error && error.message === "Razorpay is not configured.") {
      return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
    }
    console.error(error);
    return NextResponse.json({ error: "Could not verify payment." }, { status: 500 });
  }
}
