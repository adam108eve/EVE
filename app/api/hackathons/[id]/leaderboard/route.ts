import { NextRequest, NextResponse } from "next/server";
import { dbOne, dbSelect } from "@/lib/supabase-db";

type Params = { params: Promise<{ id: string }> };

// GET /api/hackathons/[id]/leaderboard
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id: hackathonId } = await params;

    const hackathon = await dbOne<{ resultsPublished: boolean }>("hackathons", { id: hackathonId }, "resultsPublished");
    if (!hackathon) return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (!hackathon.resultsPublished) {
      return NextResponse.json({ error: "Results not published yet." }, { status: 403 });
    }

    const entries = await dbSelect("leaderboard_entries", {
      select: "id,rank,displayName,score,registrationId", hackathonId: `eq.${hackathonId}`, order: "rank.asc",
    });

    return NextResponse.json(entries);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
