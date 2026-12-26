import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { dbOne } from "./supabase-db";
import { defaults, platformSchema } from "./platform";

// Reserved public content document in the existing service-only announcements table.
// Keep it out of every announcement feed. Never store credentials here.
export const siteId = "00000000-0000-4000-8000-000000000001";

function fetchSettings() {
  // Each attempt needs its own signal so Next cannot reuse a failed GET in this render.
  return dbOne<{ body: string; title: string }>(
    "announcements", { id: siteId }, "title,body", AbortSignal.timeout(3000),
  );
}

async function readPlatform() {
  // Recover inside the cached callback, before Next handles a failed background refresh.
  const row = await fetchSettings().catch(async (error: unknown) => {
    const cause = error instanceof Error ? error.cause : undefined;
    const code = cause && typeof cause === "object" && "code" in cause ? cause.code : null;
    if (code !== "UND_ERR_SOCKET" && code !== "ECONNRESET") throw error;
    await new Promise(resolve => setTimeout(resolve, 100 + Math.floor(Math.random() * 100)));
    return fetchSettings();
  });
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
