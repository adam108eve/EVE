import { cache } from "react";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { canUseIdentity, getSupabaseUser, type SupabaseAuthSession } from "@/lib/supabase-auth";
import type { HackathonRow, RegistrationRow, SubmissionRow } from "./db-types";
import { dbOne, dbSelect } from "@/lib/supabase-db";

export interface JWTPayload {
  sub: string; // local profile id
  email: string;
  role: "USER" | "ADMIN";
  name: string;
}

export const getSession = cache(async function getSession(): Promise<JWTPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("session")?.value;
  if (!token) return null;
  return resolveSession(token);
});

export async function getSessionFromRequest(req: NextRequest): Promise<JWTPayload | null> {
  const token = req.cookies.get("session")?.value;
  if (!token) return null;
  return resolveSession(token);
}

type Profile = { id: string; email: string; role: string; name: string };
type DashboardProfile = Profile & {
  college: string | null;
  registrations: (Pick<RegistrationRow, "id" | "createdAt"> & {
    hackathon: Pick<HackathonRow, "id" | "title" | "status" | "startAt" | "endAt" | "updatedAt" | "resultsPublished">;
    submission: Pick<SubmissionRow, "id" | "title" | "score" | "adminFeedback" | "submittedAt"> | null;
    history?: { submittedAt: string }[];
  })[];
};

// Reuse the verified identity only within a single server render.
const requestIdentity = cache(getSupabaseUser);

async function verifiedProfile<T extends Profile>(token: string, lookup: (authId: string) => Promise<T | null>) {
  const identity = await requestIdentity(token);
  if (!identity?.id) return null;
  const profile = await lookup(identity.id);
  if (!profile || !canUseIdentity(identity, profile.role)) return null;
  if (profile.role !== "USER" && profile.role !== "ADMIN") return null;
  const session: JWTPayload = { sub: profile.id, email: profile.email, role: profile.role, name: profile.name };
  return { session, profile };
}

async function resolveSession(accessToken: string): Promise<JWTPayload | null> {
  const result = await verifiedProfile(accessToken, authUserId =>
    dbOne<Profile>("users", { authUserId }, "id,email,role,name"));
  return result?.session ?? null;
}

// Load only the verified identity's dashboard in the same query as its current role.
export function resolveDashboard(token: string) {
  return verifiedProfile(token, async authUserId => {
    const load = (history: boolean) => dbSelect<DashboardProfile>("users", {
      select: "id,role,name,email,college,registrations:registrations(id,createdAt," +
        "hackathon:hackathons(id,title,status,startAt,endAt,updatedAt,resultsPublished)," +
        "submission:submissions(id,title,score,adminFeedback,submittedAt)" +
        (history ? ",history:submission_history(submittedAt)" : "") + ")",
      authUserId: "eq." + authUserId, "registrations.order": "createdAt.desc", limit: "1",
    });
    const [profile] = await load(true).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error &&
          ["PGRST200", "PGRST205", "42P01"].includes(String(error.code))) return load(false);
      throw error;
    });
    return profile ?? null;
  });
}

export async function getDashboard() {
  const token = (await cookies()).get("session")?.value;
  return token ? resolveDashboard(token) : null;
}

export function setSessionCookies(response: NextResponse, session: SupabaseAuthSession) {
  if (!session.access_token || !session.refresh_token) throw new Error("Supabase Auth did not return a complete session.");
  const common = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
  };
  response.cookies.set("session", session.access_token, {
    ...common,
    maxAge: Math.max(60, session.expires_in ?? 3600),
  });
  response.cookies.set("refresh_token", session.refresh_token, {
    ...common,
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearSessionCookies(response: NextResponse) {
  const common = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    maxAge: 0,
    path: "/",
  };
  response.cookies.set("session", "", common);
  response.cookies.set("refresh_token", "", common);
}
