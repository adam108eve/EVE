import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne, dbRpc, dbSelect } from "@/lib/supabase-db";
import { rankAssignmentSchema } from "@/lib/validations";

type Params = { params: Promise<{ id: string }> };

// PUT /api/admin/hackathons/[id]/rankings — save rank assignments for real participants
export async function PUT(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id: hackathonId } = await params;

  try {
    const body = await req.json();
    const parsed = rankAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const hackathon = await dbOne<{ id: string; totalSlots: number }>("hackathons", { id: hackathonId });
    if (!hackathon) return NextResponse.json({ error: "Not found." }, { status: 404 });

    const { assignments } = parsed.data;

    const registrationIds = assignments.map((assignment) => assignment.registrationId);
    if (new Set(registrationIds).size !== registrationIds.length) {
      return NextResponse.json({ error: "A participant can only be assigned once." }, { status: 400 });
    }
    // Validate uniqueness
    const ranks = assignments.map((a) => a.rank);
    const uniqueRanks = new Set(ranks);
    if (uniqueRanks.size !== ranks.length) {
      return NextResponse.json({ error: "Duplicate ranks detected." }, { status: 400 });
    }
    // Validate within bounds
    const outOfBounds = ranks.filter((r) => r < 1 || r > hackathon.totalSlots);
    if (outOfBounds.length > 0) {
      return NextResponse.json(
        { error: `Ranks must be between 1 and ${hackathon.totalSlots}.` },
        { status: 400 }
      );
    }

    const result = await dbRpc<{ ok: boolean; error?: string }>("save_leaderboard_rankings", {
      p_hackathon_id: hackathonId, p_assignments: assignments,
    });
    if (!result.ok) {
      const message = result.error === "INVALID_REGISTRATION"
        ? "One or more participants are not registered for this hackathon."
        : "Could not save rank assignments.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    alertAdmin("admin");
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}

// GET /api/admin/hackathons/[id]/rankings — get current rank assignments
export async function GET(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id: hackathonId } = await params;
  const entries = await dbSelect("leaderboard_entries", {
    select: "*,registration:registrations(user:users(name,email))", hackathonId: `eq.${hackathonId}`, order: "rank.asc",
  });
  return NextResponse.json(entries);
}
