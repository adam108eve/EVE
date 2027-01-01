import { readJson } from "@/lib/requestBody";
import { publicEvent } from "@/lib/publicEvents";
import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbUpdate, dbSelect } from "@/lib/supabase-db";
import { competitionSchema } from "@/lib/validations";

type Params = { params: Promise<{ id: string }> };

// GET /api/hackathons/[id]
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return NextResponse.json({ error: "Invalid event." }, { status: 400 });
    const hackathon = await publicEvent(id);
    if (!hackathon) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const announcements = await dbSelect("announcements", {
      select: "id,title,body,createdAt", hackathonId: `eq.${id}`, order: "createdAt.desc",
    });
    return NextResponse.json({ ...hackathon, announcements });
  } catch {
    console.error("Request failed at /api/hackathons/[id].");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}

// PUT /api/hackathons/[id] — update (ADMIN only)
export async function PUT(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  try {
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return NextResponse.json({ error: "Invalid event." }, { status: 400 });
    const body = await readJson(req);
    const parsed = competitionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }
    const rows = await dbUpdate("hackathons", { id }, { ...parsed.data, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>);
    if (!rows[0]) return NextResponse.json({ error: "Not found." }, { status: 404 });
    alertAdmin("admin");
    return NextResponse.json(rows[0]);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P1003") {
      return NextResponse.json({ error: "Pilot capacity is locked." }, { status: 409 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P1002") {
      return NextResponse.json({ error: "Event terms or final grades are locked." }, { status: 409 });
    }
    console.error("Request failed at /api/hackathons/[id].");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
