import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbSelect } from "@/lib/supabase-db";

// GET /api/admin/hackathons/[id]/registrations — list all registrations with submissions
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id: hackathonId } = await params;

  if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid event." }, { status: 400 });
  const registrations = await dbSelect("registrations", {
    select: "*,user:users(id,name,email,college),submission:submissions(*)",
    hackathonId: `eq.${hackathonId}`, order: "createdAt.asc",
  });

  return NextResponse.json(registrations, { headers: { "Cache-Control": "private, no-store" } });
}
