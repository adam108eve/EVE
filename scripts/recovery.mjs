import { createHash } from "node:crypto";

export const tables = ["users", "hackathons", "registrations", "submissions", "submission_history",
  "announcements", "leaderboard_entries", "registration_payment_orders", "razorpay_webhook_events"];

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const maxBytes = 128 * 1024 * 1024;
function requireValid(condition) {
  if (!condition) throw Error("Incomplete or inconsistent snapshot");
}
function keyPath(path) {
  requireValid(typeof path === "string" && path.startsWith("supabase:"));
  const parts = path.slice(9).split("/");
  requireValid(parts.length >= 2 && parts[0] !== "_staging" && path.endsWith(".zip") &&
    parts.every(part => /^[a-zA-Z0-9_.-]+$/.test(part) && part !== "." && part !== ".."));
  return parts.map(encodeURIComponent).join("/");
}

export function verify(data) {
  requireValid(data.version === 2 && Array.isArray(data.identities) && Array.isArray(data.files));
  for (const table of tables) {
    requireValid(Array.isArray(data[table]));
    const ids = data[table].map(row => row[table === "razorpay_webhook_events" ? "eventId" : "id"]);
    requireValid(ids.every(Boolean) && new Set(ids).size === ids.length);
  }
  const auth = new Map(data.identities.map(a => [a.id, a]));
  requireValid(auth.size === data.identities.length);
  for (const user of data.users) {
    const a = auth.get(user.authUserId);
    requireValid(!("passwordHash" in user) && a?.email && a.email.toLowerCase() === user.email.toLowerCase());
  }
  const files = new Map(data.files.map(f => [f.path, f]));
  requireValid(files.size === data.files.length && files.size === new Set(data.submissions.map(s => s.zipPath)).size);
  for (const row of data.submissions) {
    const file = files.get(row.zipPath);
    keyPath(row.zipPath);
    requireValid(file && typeof file.content === "string");
    const bytes = Buffer.from(file.content, "base64");
    requireValid(bytes.length === row.zipSize && digest(bytes) === file.sha256);
  }
}

export async function snapshot(env, request = fetch) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const origin = "https://khjuentytrxaxrjkeybp.supabase.co";
  requireValid(env.SUPABASE_URL === origin && key);
  async function read(path) {
    const response = await request(origin + path, {
      headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {}),
        ...(path.startsWith("/rest/") ? { Prefer: "count=exact" } : {}) },
      redirect: "error", signal: AbortSignal.timeout(30000), cache: "no-store",
    });
    requireValid(response.ok);
    return response;
  }
  async function metadata() {
    const out = { version: 2, identities: [] };
    for (const table of tables) {
      const fields = table === "users" ? "id,name,email,role,college,authUserId,createdAt" : "*";
      const order = table === "razorpay_webhook_events" ? "eventId" : "id";
      const response = await read("/rest/v1/" + table + "?select=" + fields + "&order=" + order + ".asc");
      const rows = await response.json();
      requireValid(Array.isArray(rows) && String(rows.length) === response.headers.get("content-range")?.split("/").pop());
      out[table] = rows;
    }
    // Only linked identities. Never serialize raw Auth responses or user-controlled metadata.
    for (const user of out.users) {
      requireValid(/^[0-9a-f-]{36}$/i.test(user.authUserId));
      const a = await (await read("/auth/v1/admin/users/" + user.authUserId)).json();
      requireValid(a.id === user.authUserId && !a.deleted_at);
      out.identities.push({ id: a.id, email: a.email, createdAt: a.created_at,
        confirmedAt: a.email_confirmed_at ?? null, testOnly: a.app_metadata?.test_signup === true,
        providers: (a.identities ?? []).map(i => i.provider).sort() });
    }
    return out;
  }
  const data = await metadata();
  const files = new Map();
  let total = 0;
  for (const row of data.submissions) {
    if (files.has(row.zipPath)) continue;
    requireValid(Number.isSafeInteger(row.zipSize) && row.zipSize > 0 && row.zipSize <= 52428800);
    total += row.zipSize;
    requireValid(total <= maxBytes);
    const res = await read("/storage/v1/object/submissions/" + keyPath(row.zipPath));
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      requireValid(size <= row.zipSize);
      chunks.push(chunk);
    }
    requireValid(size === row.zipSize);
    const bytes = Buffer.concat(chunks);
    files.set(row.zipPath, { path: row.zipPath, sha256: digest(bytes), content: bytes.toString("base64") });
  }
  requireValid(JSON.stringify(data) === JSON.stringify(await metadata()));
  data.files = [...files.values()];
  verify(data);
  return data;
}
