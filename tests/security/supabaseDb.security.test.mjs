import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("Supabase database helper stays server-only and uses a server environment key", async () => {
  const source = await readFile(path.join(root, "lib/supabase-db.ts"), "utf8");
  assert.match(source, /^import "server-only";/);
  assert.match(source, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(source, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/);
});

test("Supabase migration enables RLS and denies browser roles on app tables", async () => {
  const sql = await readFile(path.join(root, "supabase/migrations/20261214000100_supabase_app_schema.sql"), "utf8");
  for (const table of ["users", "hackathons", "registrations", "submissions", "leaderboard_entries", "announcements", "rate_limit_counters", "registration_payment_orders", "razorpay_webhook_events"]) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, "i"));
  }
  assert.match(sql, /REVOKE ALL ON TABLE[\s\S]*?FROM anon, authenticated/i);
  assert.match(sql, /GRANT ALL ON TABLE[\s\S]*?TO service_role/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.complete_paid_registration[\s\S]*?FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.complete_paid_registration[\s\S]*?TO service_role/i);
});

test("application code and dependencies no longer require Prisma", async () => {
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.dependencies?.["@prisma/client"], undefined);
  assert.equal(pkg.devDependencies?.prisma, undefined);
  for (const folder of ["app", "lib", "scripts"]) {
    const entries = await readdir(path.join(root, folder), { recursive: true });
    for (const entry of entries.filter((name) => /\.(ts|tsx|js|mjs)$/.test(name))) {
      const source = await readFile(path.join(root, folder, entry), "utf8");
      assert.doesNotMatch(source, /@prisma\/client|PrismaClient|from ["'][^"']*lib\/prisma/);
    }
  }
});
