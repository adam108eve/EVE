import { readFile } from "node:fs/promises";
import { supabaseHeaders } from "../lib/supabase-headers";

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
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!baseUrl || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.");
  if (!email || !password || password.length < 12) throw new Error("Set ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 12 characters.");
  const apiUrl = baseUrl!;
  const serviceKey = key!;

  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${apiUrl}${path}`, {
      ...init,
      headers: { ...supabaseHeaders(serviceKey), "Content-Type": "application/json", ...init.headers },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Supabase setup request failed (${response.status}).`);
    return response.status === 204 ? undefined as T : response.json() as Promise<T>;
  }

  type AuthUser = { id: string; email?: string };
  let authUser: AuthUser | undefined;
  let lastPageSize = 0;
  for (let page = 1; page <= 20; page += 1) {
    const result = await call<{ users: AuthUser[] }>(`/auth/v1/admin/users?page=${page}&per_page=1000`);
    lastPageSize = result.users.length;
    authUser = result.users.find((user) => user.email?.toLowerCase() === email);
    if (authUser || result.users.length < 1000) break;
  }
  if (!authUser && lastPageSize === 1000) throw new Error("Could not safely locate the configured admin Auth account; use a fresh project or review the Auth user list.");
  if (!authUser) {
    authUser = await call<AuthUser>("/auth/v1/admin/users", {
      method: "POST",
      body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name: process.env.ADMIN_NAME ?? "Platform Admin" } }),
    });
  }

  const existingProfiles = await call<Array<{ id: string; authUserId: string | null }>>(`/rest/v1/users?select=id,authUserId&email=eq.${encodeURIComponent(email)}&limit=1`);
  const profile = {
    authUserId: authUser.id,
    name: process.env.ADMIN_NAME ?? "Platform Admin",
    email,
    passwordHash: null,
    role: "ADMIN",
  };
  if (existingProfiles[0]) {
    if (existingProfiles[0].authUserId && existingProfiles[0].authUserId !== authUser.id) {
      throw new Error("The configured admin profile is linked to a different Auth user; refusing to change the account link.");
    }
    await call(`/rest/v1/users?id=eq.${encodeURIComponent(existingProfiles[0].id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(profile) });
  } else {
    await call("/rest/v1/users", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(profile) });
  }

  const now = Date.now();
  await call("/rest/v1/hackathons?on_conflict=id", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({
      id: "sample-hackathon-001", title: "ADAM Hackathon 2026",
      description: "Build the next generation of AI-powered applications. Showcase your innovation, creativity, and technical skills in this exciting hackathon organized by ADAM.",
      rules: "1. Teams can have 1-4 members.\n2. Projects must be original work created during the hackathon.\n3. All code must be submitted as a .zip file.\n4. Projects must include a README.\n5. Plagiarism will result in immediate disqualification.\n6. The decision of judges is final.",
      startAt: new Date(now + 2 * 86400000).toISOString(), endAt: new Date(now + 9 * 86400000).toISOString(),
      status: "UPCOMING", totalSlots: 100, maxRealParticipants: 5,
    }),
  });
  await call("/rest/v1/announcements?on_conflict=id", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ id: "sample-ann-001", hackathonId: "sample-hackathon-001", title: "Welcome to ADAM Hackathon 2026!", body: "We are thrilled to announce the ADAM Hackathon 2026. Register now to secure your spot. Good luck to all participants!" }),
  });
  console.log("Supabase seed completed. Admin credentials were not printed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Supabase seed failed.");
  process.exitCode = 1;
});
