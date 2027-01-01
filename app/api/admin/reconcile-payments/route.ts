import { alertAdmin } from "@/lib/alerts";
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { reconcilePayments } from "@/lib/reconcilePayments";
import { checkoutMode } from "@/lib/razorpay";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function run() {
  if (checkoutMode() !== "test") return NextResponse.json({ error: "Test mode required" }, { status: 503 });
  try {
    const outcomes = await reconcilePayments();
    if (outcomes.error || outcomes.review || outcomes.backlog) alertAdmin("refund");
    return NextResponse.json({ outcomes }, { status: outcomes.error ? 502 : 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    alertAdmin("refund");
    return NextResponse.json({ error: "Reconciliation unavailable" }, { status: 503 });
  }
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || secret.length < 32 || got.length !== expected.length || !timingSafeEqual(got, expected)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return run();
}

export async function POST(req: NextRequest) {
  const user = await getSessionFromRequest(req);
  if (user?.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return run();
}
