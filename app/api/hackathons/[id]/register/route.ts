import { registrationClosed } from "@/lib/hackathonTiming";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne, dbRpc } from "@/lib/supabase-db";

type Params = { params: Promise<{ id: string }> };

// POST /api/hackathons/[id]/register
export async function POST(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (session.role !== "USER") return NextResponse.json({ error: "Participant account required." }, { status: 403 });

  try {
    const { id: hackathonId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });

    const event = await dbOne<{ status: string; endAt: string }>("hackathons", { id: hackathonId }, "status,endAt,isPilot");
    if (!event) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
    if (registrationClosed(event)) return NextResponse.json({ error: "Registrations are closed." }, { status: 400 });

    const result = await dbRpc<{ ok: boolean; error?: string; registration?: unknown }>("register_for_hackathon", {
      p_user_id: session.sub, p_hackathon_id: hackathonId,
    });
    if (!result.ok) {
      const statuses: Record<string, [string, number]> = {
        NOT_FOUND: ["Hackathon not found.", 404], ENDED: ["Registrations are closed.", 400],
        ALREADY_REGISTERED: ["Already registered.", 409], FULL: ["Registration is closed.", 409],
        PAYMENT_REQUIRED: ["Payment is required to register for this hackathon.", 402],
      };
      const [error, status] = statuses[result.error ?? ""] ?? ["Internal server error.", 500];
      return NextResponse.json({ error }, { status });
    }
    return NextResponse.json(result.registration, { status: 201 });
  } catch (error) {
    if (error instanceof Error) {
      const msg = error.message;
      if (msg === "NOT_FOUND") return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
      if (msg === "ENDED") return NextResponse.json({ error: "Registrations are closed." }, { status: 400 });
      if (msg === "ALREADY_REGISTERED") return NextResponse.json({ error: "Already registered." }, { status: 409 });
      if (msg === "FULL") return NextResponse.json({ error: "Registration is closed." }, { status: 409 });
      if (msg === "PAYMENT_REQUIRED") return NextResponse.json({ error: "Payment is required to register for this hackathon." }, { status: 402 });
    }
    console.error("Request failed at /api/hackathons/[id]/register.");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}

// GET /api/hackathons/[id]/register — check registration status
export async function GET(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ registered: false });

  const { id: hackathonId } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
  const registration = await dbOne<Record<string, unknown>>("registrations", { userId: session.sub, hackathonId }, "id,createdAt,submission:submissions(id,title,submittedAt)");

  return NextResponse.json({ registered: !!registration, registration }, { headers: { "Cache-Control": "private, no-store" } });
}
