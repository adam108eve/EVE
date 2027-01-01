import { readJson } from "@/lib/requestBody";
import { publicEvents } from "@/lib/publicEvents";
import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbInsert } from "@/lib/supabase-db";
import { competitionSchema } from "@/lib/validations";

// GET /api/hackathons — list all hackathons (public)
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");

    if (status && !["UPCOMING", "LIVE", "ENDED"].includes(status)) return NextResponse.json({ error: "Invalid status." }, { status: 400 });
    return NextResponse.json((await publicEvents()).filter(row => !status || row.status === status));
  } catch {
    console.error("Request failed at /api/hackathons.");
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
    const body = await readJson(req);
    const parsed = competitionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const hackathon = await dbInsert("hackathons", parsed.data as unknown as Record<string, unknown>);
    alertAdmin("admin");
    return NextResponse.json(hackathon, { status: 201 });
  } catch {
    console.error("Request failed at /api/hackathons.");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
