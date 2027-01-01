import { readJson } from "@/lib/requestBody";
import { alertAdmin } from "@/lib/alerts";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/auth";
import { dbInsert, dbUpdate } from "@/lib/supabase-db";
import { platformSchema } from "@/lib/platform";
import { revalidateTag } from "next/cache";
import { platformTag, siteId } from "@/lib/platformStore";

const editSchema = z.object({ site: platformSchema, revision: z.uuid().nullable() }).strict();

export async function PUT(req: NextRequest) {
  const user = await getSessionFromRequest(req);
  if (user?.role !== "ADMIN") return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const result = editSchema.safeParse(await readJson(req));
  if (!result.success) {
    const issue = result.error.issues[0];
    return NextResponse.json({ error: issue.path.join(".") + " — " + issue.message }, { status: 400 });
  }
  const { site, revision } = result.data;
  const values = { title: crypto.randomUUID(), body: JSON.stringify(site), hackathonId: null };
  const conflict = () => NextResponse.json({ error: "Another admin saved changes. Reload this page before editing again." }, { status: 409 });
  try {
    if (revision === null) {
      await dbInsert("announcements", { id: siteId, ...values });
    } else {
      const rows = await dbUpdate("announcements", { id: siteId, title: revision }, values);
      if (!rows.length) return conflict();
    }
    // The database write already succeeded even if the cache service is down.
    try { revalidateTag(platformTag, { expire: 0 }); }
    catch { console.warn("Public content cache invalidation unavailable"); }
    alertAdmin("admin");
    return NextResponse.json({ revision: values.title });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return conflict();
    return NextResponse.json({ error: "Could not save. Check your connection and retry." }, { status: 503 });
  }
}
