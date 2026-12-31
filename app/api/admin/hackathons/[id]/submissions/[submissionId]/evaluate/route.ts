import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne, dbUpdate } from "@/lib/supabase-db";
import { evaluationSchema } from "@/lib/validations";

type Params = { params: Promise<{ id: string; submissionId: string }> };

// PUT /api/admin/hackathons/[id]/submissions/[submissionId]/evaluate
export async function PUT(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id: hackathonId, submissionId } = await params;

  try {
    const body = await req.json();
    const parsed = evaluationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const existing = await dbOne<Record<string, unknown>>("submissions", { id: submissionId }, "id,registration:registrations(hackathonId)");
    if (!existing || (existing as { registration?: { hackathonId: string } }).registration?.hackathonId !== hackathonId) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    const [submission] = await dbUpdate("submissions", { id: submissionId, submittedAt: parsed.data.submittedAt }, {
        score: parsed.data.score,
        adminFeedback: parsed.data.adminFeedback,
    });
    if (!submission) return NextResponse.json({ error: "This project has changed. Reload before grading." }, { status: 409 });
    alertAdmin("admin");
    return NextResponse.json(submission);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
