import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rateLimit";
import { getRazorpayConfig, razorpayRequest } from "@/lib/razorpay";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const forwarded = req.headers.get("x-real-ip");
  const ip = forwarded && forwarded.length <= 128 ? forwarded : "unknown-client";
  const [{ allowed: ipAllowed }, { allowed: userAllowed }] = await Promise.all([
    rateLimit(`payment-order:ip:${ip}`, 10, 60 * 60 * 1000),
    rateLimit(`payment-order:user:${session.sub}`, 5, 60 * 60 * 1000),
  ]);
  if (!ipAllowed || !userAllowed) return NextResponse.json({ error: "Too many payment attempts. Try again later." }, { status: 429 });

  try {
    const { id: hackathonId } = await params;
    const [hackathon, registration] = await Promise.all([
      prisma.hackathon.findUnique({ where: { id: hackathonId } }),
      prisma.registration.findUnique({ where: { userId_hackathonId: { userId: session.sub, hackathonId } } }),
    ]);
    if (!hackathon) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
    if (hackathon.status === "ENDED") return NextResponse.json({ error: "Registrations are closed." }, { status: 400 });
    if (registration) return NextResponse.json({ error: "Already registered." }, { status: 409 });
    if (hackathon.registrationFeePaise < 100) return NextResponse.json({ error: "This hackathon has free registration." }, { status: 400 });

    const config = getRazorpayConfig();
    const existingAttempt = await prisma.registrationPaymentOrder.findFirst({
      where: { userId: session.sub, hackathonId, status: "CREATED" },
      orderBy: { createdAt: "desc" },
    });
    if (existingAttempt?.amountPaise === hackathon.registrationFeePaise) {
      return NextResponse.json({ keyId: config.keyId, orderId: existingAttempt.orderId, amountPaise: existingAttempt.amountPaise, currency: "INR", hackathonTitle: hackathon.title });
    }

    const count = await prisma.registration.count({ where: { hackathonId } });
    if (count >= hackathon.maxRealParticipants) return NextResponse.json({ error: "Registrations are full." }, { status: 409 });

    const receipt = `eve_${randomUUID().replaceAll("-", "")}`;
    const order = await razorpayRequest<{ id: string }>("/orders", {
      method: "POST",
      body: JSON.stringify({ amount: hackathon.registrationFeePaise, currency: "INR", receipt, notes: { hackathonId, participantId: session.sub } }),
    });
    await prisma.registrationPaymentOrder.create({
      data: { userId: session.sub, hackathonId, orderId: order.id, amountPaise: hackathon.registrationFeePaise, currency: "INR", status: "CREATED" },
    });
    return NextResponse.json({ keyId: config.keyId, orderId: order.id, amountPaise: hackathon.registrationFeePaise, currency: "INR", hackathonTitle: hackathon.title });
  } catch (error) {
    if (error instanceof Error && error.message === "Razorpay is not configured.") return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
    console.error(error);
    return NextResponse.json({ error: "Could not start payment." }, { status: 500 });
  }
}
