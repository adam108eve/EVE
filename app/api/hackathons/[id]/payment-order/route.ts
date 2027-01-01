import { alertAdmin } from "@/lib/alerts";
import { clientIp } from "@/lib/limits";
import { testOrder, ORDER_TTL } from "@/lib/registrationPayments";
import { registrationClosed } from "@/lib/hackathonTiming";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbCount, dbInsert, dbOne, dbSelect } from "@/lib/supabase-db";
import { rateLimit } from "@/lib/rateLimit";
import { getRazorpayConfig, razorpayRequest } from "@/lib/razorpay";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (session.role !== "USER") return NextResponse.json({ error: "Participant account required." }, { status: 403 });

  const ip = clientIp(req.headers);
  const [{ allowed: ipAllowed }, { allowed: userAllowed }] = await Promise.all([
    rateLimit(`payment-order:ip:${ip}`, 10, 60 * 60 * 1000),
    rateLimit(`payment-order:user:${session.sub}`, 5, 60 * 60 * 1000),
  ]);
  if (!ipAllowed || !userAllowed) return NextResponse.json({ error: "Too many payment attempts. Try again later." }, { status: 429 });

  try {
    const { id: hackathonId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
    const [hackathon, registration] = await Promise.all([
      dbOne<{ id: string; title: string; status: string; endAt: string; registrationFeePaise: number; prizePoolPaise: number; maxRealParticipants: number }>("hackathons", { id: hackathonId }, "id,title,status,endAt,registrationFeePaise,prizePoolPaise,maxRealParticipants,isPilot"),
      dbOne<{ id: string }>("registrations", { userId: session.sub, hackathonId }),
    ]);
    if (!hackathon) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
    if (registrationClosed(hackathon)) return NextResponse.json({ error: "Registrations are closed." }, { status: 400 });
    if (registration) return NextResponse.json({ error: "Already registered." }, { status: 409 });
    if (hackathon.registrationFeePaise < 100) return NextResponse.json({ error: hackathon.registrationFeePaise === 0 ? "This hackathon has free registration." : "Registration fee must be at least 1 rupee. Contact the organizer." }, { status: 400 });

    const count = await dbCount("registrations", { hackathonId });
    if (count >= hackathon.maxRealParticipants) return NextResponse.json({ error: "Registration is closed." }, { status: 409 });

    if (!Number.isSafeInteger(hackathon.prizePoolPaise) || hackathon.prizePoolPaise < 100) {
      return NextResponse.json({ error: "Test prize pool is not configured." }, { status: 409 });
    }
    const config = getRazorpayConfig();
    const existingAttempts = await dbSelect<{ paymentMode?: string; orderId: string; amountPaise: number; createdAt: string }>("registration_payment_orders", {
      select: "*", paymentMode: "eq.test", userId: `eq.${session.sub}`, hackathonId: `eq.${hackathonId}`, status: "eq.CREATED", order: "createdAt.desc", limit: "1",
    });
    const existingAttempt = existingAttempts[0];
    if (existingAttempt?.amountPaise === hackathon.registrationFeePaise && testOrder(existingAttempt)
      && Date.parse(existingAttempt.createdAt) > Date.now() - ORDER_TTL) {
      return NextResponse.json({ keyId: config.keyId, orderId: existingAttempt.orderId, amountPaise: existingAttempt.amountPaise, currency: "INR", hackathonTitle: hackathon.title });
    }

    const receipt = `eve_${randomUUID().replaceAll("-", "")}`;
    const order = await razorpayRequest<{ id: string }>("/orders", {
      method: "POST",
      body: JSON.stringify({ amount: hackathon.registrationFeePaise, currency: "INR", receipt, notes: { hackathonId, participantId: session.sub } }),
    });
    if (!/^order_[A-Za-z0-9]+$/.test(order.id)) throw new Error("Invalid order");
    await dbInsert("registration_payment_orders", {
      id: "test:" + randomUUID(), paymentMode: "test", userId: session.sub, hackathonId, orderId: order.id,
      amountPaise: hackathon.registrationFeePaise, currency: "INR", status: "CREATED",
      // Older databases require this timestamp without a column default.
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json({ keyId: config.keyId, orderId: order.id, amountPaise: hackathon.registrationFeePaise, currency: "INR", hackathonTitle: hackathon.title });
  } catch (error) {
    if (error instanceof Error && error.message === "Razorpay is not configured.") return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
    console.error("Request failed at /api/hackathons/[id]/payment-order.");
    alertAdmin("payment");
    return NextResponse.json({ error: "Could not start payment." }, { status: 500 });
  }
}
