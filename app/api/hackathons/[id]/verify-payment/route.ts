import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne, dbUpdate } from "@/lib/supabase-db";
import { completePaidRegistration, type CapturedPayment } from "@/lib/registrationPayments";
import { getRazorpayConfig, razorpayRequest, refundPayment, verifyCheckoutSignature } from "@/lib/razorpay";

export const runtime = "nodejs";

const callbackSchema = z.object({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
});

async function refundIfRequired(payment: CapturedPayment) {
  await dbUpdate("registration_payment_orders", { orderId: payment.order_id }, { status: "REFUND_REQUIRED", paymentId: payment.id, updatedAt: new Date().toISOString() });
  try {
    const status = await refundPayment(payment.id, payment.amount);
    await dbUpdate("registration_payment_orders", { orderId: payment.order_id }, { status, updatedAt: new Date().toISOString() });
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
    let body: unknown;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid payment response." }, { status: 400 }); }
    const parsed = callbackSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid payment response." }, { status: 400 });
    const callback = parsed.data;
    const attempt = await dbOne<{ id: string; orderId: string; amountPaise: number; currency: string }>("registration_payment_orders", {
      orderId: callback.razorpay_order_id, hackathonId, userId: session.sub,
    });
    if (!attempt) return NextResponse.json({ error: "Payment order not found." }, { status: 404 });

    const { keySecret } = getRazorpayConfig();
    if (!verifyCheckoutSignature(attempt.orderId, callback.razorpay_payment_id, callback.razorpay_signature, keySecret)) {
      return NextResponse.json({ error: "Payment signature is invalid." }, { status: 400 });
    }

    const payment = await razorpayRequest<CapturedPayment>(`/payments/${encodeURIComponent(callback.razorpay_payment_id)}`);
    if (payment.order_id !== attempt.orderId || payment.amount !== attempt.amountPaise || payment.currency !== attempt.currency) {
      return NextResponse.json({ error: "Payment details do not match the order." }, { status: 400 });
    }
    if (payment.status !== "captured") return NextResponse.json({ error: "Payment has not been captured yet. Check again shortly." }, { status: 409 });

    try {
      const registration = await completePaidRegistration(payment);
      return NextResponse.json({ registration });
    } catch (error) {
      if (error instanceof Error && ["FULL_REFUND_REQUIRED", "FEE_CHANGED", "ENDED", "ALREADY_REGISTERED"].includes(error.message)) {
        const refundStatus = await refundIfRequired(payment);
        return NextResponse.json({
          error: refundStatus === "REFUND_REQUIRED"
            ? "Payment succeeded, but the registration could not be completed. Contact the organizer to arrange a refund."
            : "Payment succeeded, but a seat was unavailable. A refund has been initiated.",
        }, { status: 409 });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof Error && error.message === "Razorpay is not configured.") return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
    console.error(error);
    return NextResponse.json({ error: "Could not verify payment." }, { status: 500 });
  }
}
