import { readFile } from "node:fs/promises";
import path from "node:path";

async function loadEnvFile() {
  try {
    const contents = await readFile(".env", "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function main() {
  await loadEnvFile();
  const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !key) throw new Error("Set Supabase server credentials before migrating files.");
  const { deleteFile, getFileBuffer, uploadFile } = await import("../lib/storage");
  const apiUrl = baseUrl;
  const serviceKey = key;
  let moved = 0;
  let failed = 0;
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const response = await fetch(`${apiUrl}/rest/v1/submissions?select=id,zipPath,registration:registrations(hackathonId)&order=id.asc&limit=${pageSize}&offset=${offset}`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, cache: "no-store",
    });
    if (!response.ok) throw new Error(`Could not list submissions (${response.status}).`);
    const submissions = await response.json() as Array<{ id: string; zipPath: string; registration: { hackathonId: string } | null }>;
    for (const submission of submissions) {
      if (submission.zipPath.startsWith("supabase:") || !submission.registration) continue;
      let newPath: string | undefined;
      try {
        const file = await getFileBuffer(submission.zipPath);
        const uploaded = await uploadFile(submission.registration.hackathonId, file, path.basename(submission.zipPath));
        newPath = uploaded.relativePath;
        const update = await fetch(`${apiUrl}/rest/v1/submissions?id=eq.${encodeURIComponent(submission.id)}`, {
          method: "PATCH", headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ zipPath: newPath }), cache: "no-store",
        });
        if (!update.ok) throw new Error(`Database update failed (${update.status}).`);
        await deleteFile(submission.zipPath);
        moved += 1;
      } catch (error) {
        if (newPath) await deleteFile(newPath);
        failed += 1;
        console.error(`Could not migrate submission ${submission.id}:`, error instanceof Error ? error.message : "unknown error");
      }
    }
    if (submissions.length < pageSize) break;
  }
  console.log(`Moved ${moved} submission file(s); ${failed} failed.`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Submission migration failed.");
  process.exitCode = 1;
});
