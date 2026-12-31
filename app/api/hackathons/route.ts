import { alertAdmin } from "@/lib/alerts";
import { eventStatus, type Schedule } from "@/lib/hackathonTiming";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbInsert, dbSelect } from "@/lib/supabase-db";
import { hackathonSchema } from "@/lib/validations";

// GET /api/hackathons — list all hackathons (public)
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");

    if (status && !["UPCOMING", "LIVE", "ENDED"].includes(status)) return NextResponse.json({ error: "Invalid status." }, { status: 400 });
    const hackathons = await dbSelect<Schedule & { registrations: Array<{ count: number }> }>("hackathons", {
      select: "id,title,description,startAt,endAt,status,totalSlots,maxRealParticipants,registrationFeePaise,resultsPublished,registrations(count)",
      order: "startAt.asc",
    });
    return NextResponse.json(hackathons.map(({ registrations, ...h }) => ({
      ...h, status: eventStatus(h), _count: { registrations: registrations?.[0]?.count ?? 0 },
    })).filter((row) => !status || row.status === status));
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}

// POST /api/hackathons — create hackathon (ADMIN only)
export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = hackathonSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const hackathon = await dbInsert("hackathons", parsed.data as unknown as Record<string, unknown>);
    alertAdmin("admin");
    return NextResponse.json(hackathon, { status: 201 });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
