import { supabaseHeaders } from "../lib/supabase-headers";

export async function verifyAndLink(
  apiUrl: string, serviceKey: string, submission: { id: string; zipPath: string },
  newPath: string, file: Buffer, getFileBuffer: (path: string) => Promise<Buffer>,
) {
  const copy = await getFileBuffer(newPath);
  if (!copy.equals(file)) throw new Error("Destination verification failed.");
  // A concurrent resubmission must win. Retain both files on ambiguous outcomes.
  const filters = new URLSearchParams({
    id: "eq." + submission.id, zipPath: "eq." + submission.zipPath, select: "id,zipPath",
  });
  const update = await fetch(`${apiUrl}/rest/v1/submissions?${filters}`, {
    method: "PATCH", headers: { ...supabaseHeaders(serviceKey), "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ zipPath: newPath }), cache: "no-store",
  });
  if (!update.ok) throw new Error(`Database update failed (${update.status}).`);
  const rows = await update.json();
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.id !== submission.id || rows[0]?.zipPath !== newPath) {
    throw new Error("Migration was not confirmed.");
  }
}
