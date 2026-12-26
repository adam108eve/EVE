import "server-only";
import { cache } from "react";
import { dbOne } from "./supabase-db";
import { defaults, platformSchema } from "./platform";

// Reserved public content document in the existing service-only announcements table.
// Keep it out of every announcement feed. Never store credentials here.
export const siteId = "00000000-0000-4000-8000-000000000001";
export const loadPlatform = cache(async () => {
  const row = await dbOne<{ body: string; title: string }>("announcements", { id: siteId }, "title,body");
  if (!row) return { site: defaults, revision: null };
  return { site: platformSchema.parse(JSON.parse(row.body)), revision: row.title };
});

// Only public presentation can use fallback content. Keep admin and award reads strict.
export const publicPlatform = cache(async () => loadPlatform().catch(() => {
  console.warn("Platform content unavailable, showing default branding");
  return { site: defaults, revision: null };
}));
