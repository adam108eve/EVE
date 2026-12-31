import { alertAdmin } from "@/lib/alerts";
import { eventStatus, type Schedule } from "@/lib/hackathonTiming";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbCount, dbOne, dbUpdate, dbSelect } from "@/lib/supabase-db";
import { hackathonSchema } from "@/lib/validations";

type Params = { params: Promise<{ id: string }> };

// GET /api/hackathons/[id]
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const hackathon = await dbOne<Schedule>("hackathons", { id });
    if (!hackathon) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const [registrationCount, announcements] = await Promise.all([
      dbCount("registrations", { hackathonId: id }),
      dbSelect("announcements", { select: "*", hackathonId: `eq.${id}`, order: "createdAt.desc" }),
    ]);
    return NextResponse.json({ ...hackathon, status: eventStatus(hackathon), announcements, _count: { registrations: registrationCount } });
  } catch (error) {
    console.error(error);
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
    const body = await req.json();
    const parsed = hackathonSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }
    const rows = await dbUpdate("hackathons", { id }, { ...parsed.data, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>);
    if (!rows[0]) return NextResponse.json({ error: "Not found." }, { status: 404 });
    alertAdmin("admin");
    return NextResponse.json(rows[0]);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
