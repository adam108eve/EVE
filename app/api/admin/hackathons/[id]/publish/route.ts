import { readJson } from "@/lib/requestBody";
import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbRpc } from "@/lib/supabase-db";
import { z } from "zod";

const publication = z.object({ publish: z.literal(true) }).strict();

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(req);
  if (session?.role !== "ADMIN") return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !publication.safeParse(await readJson(req)).success) {
    return NextResponse.json({ error: "Invalid publication request." }, { status: 400 });
  }
  try {
    const result = await dbRpc<{ resultsPublished?: boolean; error?: string }>("publish_human_results", {
      p_event: id, p_admin: session.sub,
    });
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.error === "Forbidden" ? 403 : 409 });
    if (result.resultsPublished !== true) throw new Error("Missing publication confirmation");
    alertAdmin("admin");
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Publication unconfirmed. Refresh to check the results." }, { status: 503 });
  }
}
