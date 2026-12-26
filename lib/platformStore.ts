import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { dbOne } from "./supabase-db";
import { defaults, platformSchema } from "./platform";

// Reserved public content document in the existing service-only announcements table.
// Keep it out of every announcement feed. Never store credentials here.
export const siteId = "00000000-0000-4000-8000-000000000001";
async function readPlatform() {
  const row = await dbOne<{ body: string; title: string }>("announcements", { id: siteId }, "title,body");
  if (!row) return { site: defaults, revision: null };
  return { site: platformSchema.parse(JSON.parse(row.body)), revision: row.title };
}

export const loadPlatform = cache(readPlatform);
export const platformTag = "eve-public-platform-v1";
// Scope by backend. Never cache the session, a private profile or an error fallback.
const cachedContent = unstable_cache(readPlatform, [platformTag, process.env.SUPABASE_URL ?? ""], {
  tags: [platformTag], revalidate: 60,
});

// Only public presentation can use fallback content. Keep admin and award reads strict.
export const presentationSettings = cache(cachedContent);
export const publicPlatform = cache(async () => presentationSettings().catch(() => {
  console.warn("Platform content unavailable, showing default branding");
  return { site: defaults, revision: null };
}));
