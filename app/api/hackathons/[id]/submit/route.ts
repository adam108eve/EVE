import { alertAdmin } from "@/lib/alerts";
import { clientIp, boundedBody, BodyError, reserveUpload } from "@/lib/limits";
import { z } from "zod";
import { eventStatus, type Schedule } from "@/lib/hackathonTiming";
import { INLINE_LIMIT, ZIP_LIMIT } from "@/lib/submissionUpload";
import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { dbOne, dbUpsert } from "@/lib/supabase-db";
import { uploadFile, deleteFile, getFileBuffer, signStagedUpload, stagedKey, validateZip } from "@/lib/storage";
import { submissionSchema } from "@/lib/validations";
import { rateLimit } from "@/lib/rateLimit";

type Params = { params: Promise<{ id: string }> };

// POST /api/hackathons/[id]/submit — create or replace submission
export async function POST(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const ip = clientIp(req.headers);
  const limits = await Promise.all([
    rateLimit("upload:ip:" + ip, 10, 60 * 1000),
    rateLimit("upload:user:" + session.sub, 10, 60 * 1000),
  ]);
  const allowed = limits.every(limit => limit.allowed);
  if (!allowed) alertAdmin("blocked");
  if (!allowed) return NextResponse.json({ error: "Too many uploads. Wait a minute." }, { status: 429 });

  const release = reserveUpload(session.sub);
  if (!release) return NextResponse.json({ error: "Upload busy. Retry shortly." }, { status: 429 });
  try {
    const { id: hackathonId } = await params;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });

    // Check registered
    const registration = await dbOne<{ id: string; hackathon: Schedule; submission: { zipPath: string } | null }>(
      "registrations", { userId: session.sub, hackathonId }, "id,hackathon:hackathons(status,startAt,endAt),submission:submissions(zipPath)"
    );
    if (!registration) return NextResponse.json({ error: "Not registered for this hackathon." }, { status: 403 });

    if (eventStatus(registration.hackathon) !== "LIVE") {
      return NextResponse.json({ error: "Submissions are only open during a live hackathon." }, { status: 400 });
    }

    const contentLengthHeader = req.headers.get("content-length");
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (!Number.isFinite(contentLength) || contentLength <= 0) {
      return NextResponse.json({ error: "A valid Content-Length header is required for ZIP uploads." }, { status: 411 });
    }
    if (contentLength > INLINE_LIMIT + 128 * 1024) {
      return NextResponse.json({ error: "Use the large file upload option." }, { status: 413 });
    }
    const bytes = await boundedBody(req, INLINE_LIMIT + 128 * 1024);
    if (bytes.length !== contentLength) return NextResponse.json({ error: "Invalid size." }, { status: 400 });
    const formData = await new Response(new Uint8Array(bytes), { headers: req.headers }).formData().catch(() => null);
    if (!formData) return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
    const title = formData.get("title") as string;
    const description = formData.get("description") as string;
    const repoUrl = (formData.get("repoUrl") as string) || undefined;
    const parsed = submissionSchema.safeParse({ title, description, repoUrl: repoUrl || "" });
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    if (formData.get("action") === "prepare") {
      const limit = await rateLimit("stage:" + session.sub, 10, 60 * 60 * 1000);
      if (!limit.allowed) return NextResponse.json({ error: "Too many large uploads. Try later." }, { status: 429 });
      return NextResponse.json(await signStagedUpload(registration.id), { headers: { "Cache-Control": "no-store" } });
    }

    const uploadId = formData.get("uploadId");
    const file = formData.get("file");
    let buffer: Buffer;
    let filename: string;
    if (uploadId !== null) {
      const parsedId = z.uuid().safeParse(uploadId);
      if (!parsedId.success || file) return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
      const staged = "supabase:" + stagedKey(registration.id, parsedId.data);
      filename = "project.zip";
      try {
        buffer = await getFileBuffer(staged);
      } catch {
        return NextResponse.json({ error: "Upload unavailable. Select the ZIP and retry." }, { status: 400 });
      } finally {
        await deleteFile(staged);
      }
    } else {
      if (!(file instanceof File)) return NextResponse.json({ error: "No file provided." }, { status: 400 });
      if (file.size > INLINE_LIMIT) return NextResponse.json({ error: "Please retry using the large upload option." }, { status: 413 });
      filename = file.name;
      buffer = Buffer.from(await file.arrayBuffer());
    }
    if (buffer.length > ZIP_LIMIT) return NextResponse.json({ error: "File exceeds 50 MB limit." }, { status: 413 });
    const validation = validateZip(buffer, filename, buffer.length);
    if (!validation.valid) return NextResponse.json({ error: validation.error }, { status: 400 });

    const { relativePath, size } = await uploadFile(hackathonId, buffer, filename);
    if (eventStatus(registration.hackathon) !== "LIVE") {
      await deleteFile(relativePath);
      return NextResponse.json({ error: "Submission deadline has passed." }, { status: 400 });
    }
    let submission;
    try {
      submission = await dbUpsert<{ id: string; submittedAt: string }>("submissions", {
          registrationId: registration.id,
          title: parsed.data.title,
          description: parsed.data.description,
          repoUrl: parsed.data.repoUrl || null,
          zipPath: relativePath,
          zipSize: size,
          score: null,
          adminFeedback: null,
          submittedAt: new Date().toISOString(),
        }, ["registrationId"]);
      if (submission.length !== 1) throw new Error("Submission write not confirmed.");
    } catch (error) {
      // A network timeout may arrive after commit. Only delete on a confirmed rejection.
      if (error && typeof error === "object" && "status" in error && Number(error.status) < 500) {
        await deleteFile(relativePath);
        if ("code" in error && error.code === "P1001") {
          return NextResponse.json({ error: "Submissions are closed." }, { status: 400 });
        }
      }
      throw error;
    }

    // Keep the previous upload intact until the replacement is safely stored
    // and its database reference has been committed.
    if (registration.submission?.zipPath && registration.submission.zipPath !== relativePath) {
      await deleteFile(registration.submission.zipPath);
    }

    return NextResponse.json(submission.map(({ id, submittedAt }) => ({ id, submittedAt })),  { status: 201 });
  } catch (error) {
    if (error instanceof BodyError) return NextResponse.json({ error: "Upload rejected." }, { status: error.status });
    console.error("Submission failed");
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  } finally { release(); }
}

// GET /api/hackathons/[id]/submit — get own submission
export async function GET(req: NextRequest, { params }: Params) {
  const session = await getSessionFromRequest(req);
  if (!session) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const { id: hackathonId } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(hackathonId)) return NextResponse.json({ error: "Invalid identifier." }, { status: 400 });
  const registration = await dbOne<{ submission: unknown | null }>("registrations", { userId: session.sub, hackathonId }, "submission:submissions(id,title,description,repoUrl,zipSize,submittedAt)");

  if (!registration) return NextResponse.json({ error: "Not registered." }, { status: 404 });
  return NextResponse.json({ submission: registration.submission }, { headers: { "Cache-Control": "private, no-store" } });
}
