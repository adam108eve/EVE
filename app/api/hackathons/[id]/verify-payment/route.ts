import { readJson } from "@/lib/requestBody";
import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne } from "@/lib/supabase-db";
import { requiresRefund, completePaidRegistration, refundIfRequired, type CapturedPayment } from "@/lib/registrationPayments";
import { getRazorpayConfig, razorpayRequest, verifyCheckoutSignature } from "@/lib/razorpay";

export const runtime = "nodejs";

const callbackSchema = z.object({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  try {
    const { id: hackathonId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
    let body: unknown;
    try { body = await readJson(req, 8192); } catch { return NextResponse.json({ error: "Invalid payment response." }, { status: 400 }); }
    const parsed = callbackSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid payment response." }, { status: 400 });
    const callback = parsed.data;
    const attempt = await dbOne<{ id: string; orderId: string; amountPaise: number; currency: string }>("registration_payment_orders", {
      paymentMode: "test", orderId: callback.razorpay_order_id, hackathonId, userId: session.sub,
    });
    if (!attempt) return NextResponse.json({ error: "Payment order not found." }, { status: 404 });

    const { keySecret } = getRazorpayConfig();
    if (!verifyCheckoutSignature(attempt.orderId, callback.razorpay_payment_id, callback.razorpay_signature, keySecret)) {
      return NextResponse.json({ error: "Payment signature is invalid." }, { status: 400 });
    }

    const payment = await razorpayRequest<CapturedPayment>(`/payments/${encodeURIComponent(callback.razorpay_payment_id)}`);
    if (payment.id !== callback.razorpay_payment_id || payment.order_id !== attempt.orderId || payment.amount !== attempt.amountPaise || payment.currency !== attempt.currency) {
      return NextResponse.json({ error: "Payment details do not match the order." }, { status: 400 });
    }
    if (payment.status !== "captured") return NextResponse.json({ error: "Payment has not been captured yet. Check again shortly." }, { status: 409 });

    try {
      const registration = await completePaidRegistration(payment);
      return NextResponse.json({ registration });
    } catch (error) {
      if (requiresRefund(error)) {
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
    console.error("Request failed at /api/hackathons/[id]/verify-payment.");
    alertAdmin("payment");
    return NextResponse.json({ error: "Could not verify payment." }, { status: 500 });
  }
}
