import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne, dbSelect } from "@/lib/supabase-db";

type Params = { params: Promise<{ id: string }> };

// GET /api/hackathons/[id]/leaderboard
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const session = await getSessionFromRequest(req);
    if (session?.role !== "ADMIN") return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    const { id: hackathonId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid event." }, { status: 400 });

    const hackathon = await dbOne<{ resultsPublished: boolean }>("hackathons", { id: hackathonId }, "resultsPublished");
    if (!hackathon) return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (!hackathon.resultsPublished) {
      return NextResponse.json({ error: "Results not published yet." }, { status: 403 });
    }

    const entries = await dbSelect("leaderboard_entries", {
      select: "id,rank:place,displayName,score,prizePaise",
      registrationId: "not.is.null", isPlaceholder: "eq.false", prizePaise: "not.is.null", hackathonId: `eq.${hackathonId}`, order: "rank.asc",
    });

    return NextResponse.json(entries, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    console.error("Request failed at /api/hackathons/[id]/leaderboard.");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
