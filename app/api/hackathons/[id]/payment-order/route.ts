import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { getTrustedClientIp, rateLimit } from "@/lib/rateLimit";
import { getRazorpayConfig, razorpayRequest } from "@/lib/razorpay";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const ip = getTrustedClientIp(req.headers);
  const [{ allowed: ipAllowed }, { allowed: userAllowed }] = await Promise.all([
    rateLimit(`payment-order:ip:${ip}`, 10, 60 * 60 * 1000),
    rateLimit(`payment-order:user:${session.sub}`, 5, 60 * 60 * 1000),
  ]);
  if (!ipAllowed || !userAllowed) return NextResponse.json({ error: "Too many payment attempts. Try again later." }, { status: 429 });

  try {
    const { id: hackathonId } = await params;
    const supabase = supabaseAdmin();
    const [{ data: hackathon, error: hackathonError }, { data: registration, error: registrationError }] = await Promise.all([
      supabase.from("hackathons").select("id, title, status, registrationFeePaise, maxRealParticipants").eq("id", hackathonId).maybeSingle(),
      supabase.from("registrations").select("id").eq("userId", session.sub).eq("hackathonId", hackathonId).maybeSingle(),
    ]);
    if (hackathonError) throw hackathonError;
    if (registrationError) throw registrationError;
    if (!hackathon) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
    if (hackathon.status === "ENDED") return NextResponse.json({ error: "Registrations are closed." }, { status: 400 });
    if (registration) return NextResponse.json({ error: "Already registered." }, { status: 409 });
    if (hackathon.registrationFeePaise < 100) return NextResponse.json({ error: "This hackathon has free registration." }, { status: 400 });

    const config = getRazorpayConfig();
    const { data: existingAttempt, error: attemptLookupError } = await supabase.from("registration_payment_orders")
      .select("orderId, amountPaise, status")
      .eq("userId", session.sub).eq("hackathonId", hackathonId).eq("status", "CREATED")
      .order("createdAt", { ascending: false }).limit(1).maybeSingle();
    if (attemptLookupError) throw attemptLookupError;
    if (existingAttempt?.amountPaise === hackathon.registrationFeePaise) {
      return NextResponse.json({
        keyId: config.keyId,
        orderId: existingAttempt.orderId,
        amountPaise: existingAttempt.amountPaise,
        currency: "INR",
        hackathonTitle: hackathon.title,
      });
    }

    const { count, error: countError } = await supabase.from("registrations")
      .select("id", { count: "exact", head: true }).eq("hackathonId", hackathonId);
    if (countError) throw countError;
    if ((count ?? 0) >= hackathon.maxRealParticipants) return NextResponse.json({ error: "Registrations are full." }, { status: 409 });

    const receipt = `eve_${randomUUID().replaceAll("-", "")}`;
    const order = await razorpayRequest<{ id: string }>("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount: hackathon.registrationFeePaise,
        currency: "INR",
        receipt,
        notes: { hackathonId, participantId: session.sub },
      }),
    });
    const { error: insertError } = await supabase.from("registration_payment_orders").insert({
      userId: session.sub,
      hackathonId,
      orderId: order.id,
      amountPaise: hackathon.registrationFeePaise,
      currency: "INR",
      status: "CREATED",
    });
    if (insertError) throw insertError;

    return NextResponse.json({
      keyId: config.keyId,
      orderId: order.id,
      amountPaise: hackathon.registrationFeePaise,
      currency: "INR",
      hackathonTitle: hackathon.title,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Razorpay is not configured.") {
      return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
    }
    console.error(error);
    return NextResponse.json({ error: "Could not start payment." }, { status: 500 });
  }
}
