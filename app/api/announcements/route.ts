import { readJson } from "@/lib/requestBody";
import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbInsert, dbSelect } from "@/lib/supabase-db";
import { siteId } from "@/lib/platformStore";
import { announcementSchema } from "@/lib/validations";

// GET /api/announcements — list announcements (optionally filtered by hackathonId)
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const hackathonId = searchParams.get("hackathonId");

  const announcements = await dbSelect("announcements", {
    id: "neq." + siteId, select: "*,hackathon:hackathons(title)", ...(hackathonId ? { hackathonId: `eq.${hackathonId}` } : {}), order: "createdAt.desc",
  });
  return NextResponse.json(announcements);
}

// POST /api/announcements — create (ADMIN only)
export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const body = await readJson(req);
    const parsed = announcementSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const announcement = await dbInsert("announcements", {
        title: parsed.data.title,
        body: parsed.data.body,
        hackathonId: parsed.data.hackathonId || null,
    });
    alertAdmin("admin");
    return NextResponse.json(announcement, { status: 201 });
  } catch {
    console.error("Request failed at /api/announcements.");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
