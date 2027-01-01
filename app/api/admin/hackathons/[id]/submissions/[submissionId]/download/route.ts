import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne } from "@/lib/supabase-db";
import { getFileBuffer } from "@/lib/storage";

type Params = { params: Promise<{ id: string; submissionId: string }> };

// GET /api/admin/hackathons/[id]/submissions/[submissionId]/download
export async function GET(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { id: hackathonId, submissionId } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId) || !/^[A-Za-z0-9_-]{1,128}$/.test(submissionId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });

  const submission = await dbOne<{ zipPath: string }>("submissions", { id: submissionId }, "zipPath,registration:registrations(hackathonId)");
  if (!submission || (submission as unknown as { registration?: { hackathonId: string } }).registration?.hackathonId !== hackathonId) return NextResponse.json({ error: "Not found." }, { status: 404 });

  let buffer: Buffer;
  try {
    buffer = await getFileBuffer(submission.zipPath);
  } catch {
    return NextResponse.json({ error: "File not found on server." }, { status: 404 });
  }
  alertAdmin("downloads");
  const filename = submission.zipPath.split("/").pop() ?? "submission.zip";

  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= buffer.length) return controller.close();
      controller.enqueue(new Uint8Array(buffer.subarray(offset, offset + 65536)));
      offset += 65536;
    },
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
