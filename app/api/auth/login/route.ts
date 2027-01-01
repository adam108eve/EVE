import { readJson } from "@/lib/requestBody";
import { alertAdmin } from "@/lib/alerts";
import { clientIp } from "@/lib/limits";
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { dbInsert, dbOne, dbUpdate } from "@/lib/supabase-db";
import { setSessionCookies } from "@/lib/auth";
import { loginSchema, registerSchema } from "@/lib/validations";
import { rateLimit } from "@/lib/rateLimit";
import { authErrorCode, canUseIdentity, createSupabaseUser, getSupabaseAuthErrorStatus, signInWithSupabase, type SupabaseAuthSession } from "@/lib/supabase-auth";

type AppUser = { id: string; authUserId: string | null; email: string; name: string; college: string | null; passwordHash: string | null; role: "USER" | "ADMIN" };

async function findAppUser(email: string) {
  return dbOne<AppUser>("users", { email: email.trim().toLowerCase() });
}

async function linkAuthUser(authUser: SupabaseAuthSession["user"], email: string, password: string) {
  if (!authUser?.id || authUser.email?.toLowerCase() !== email) return null;
  const existing = await findAppUser(email);
  if (!canUseIdentity(authUser, existing?.role ?? "USER")) return null;
  if (existing) {
    if (existing.authUserId) return existing.authUserId === authUser.id ? existing : null;
    if (authUser.app_metadata?.test_signup || !existing.passwordHash ||
        !await bcrypt.compare(password, existing.passwordHash)) return null;
    // Do not replace a link installed by another request.
    const rows = await dbUpdate<AppUser>("users", { id: existing.id, authUserId: null }, {
      authUserId: authUser.id, passwordHash: null,
    });
    return rows[0] ?? null;
  }
  if (email === process.env.ADMIN_EMAIL?.trim().toLowerCase()) return null;
  const name = registerSchema.shape.name.safeParse(authUser.user_metadata?.name);
  const college = registerSchema.shape.college.safeParse(authUser.user_metadata?.college);
  return dbInsert<AppUser>("users", {
    authUserId: authUser.id, email, role: "USER", passwordHash: null,
    name: name.data ?? email.split("@")[0], college: college.data || null,
  });
}

const denied = () => { alertAdmin("login"); return NextResponse.json({ error: "Invalid email or password." }, { status: 401 }); };

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req.headers);
    const { allowed } = await rateLimit("login:" + ip, 5, 60 * 1000);
    if (!allowed) {
      alertAdmin("blocked");
      return NextResponse.json({ error: "Too many login attempts. Try again in a minute." }, { status: 429 });
    }
    const parsed = loginSchema.safeParse(await readJson(req, 8192));
    if (!parsed.success) return NextResponse.json({ error: "Invalid credentials." }, { status: 400 });
    const { email, password } = parsed.data;
    const account = await rateLimit("login:account:" + email, 10, 60 * 1000);
    if (!account.allowed) {
      return NextResponse.json({ error: "Too many login attempts. Try again in a minute." }, { status: 429, headers: { "Retry-After": "60" } });
    }
    let authSession: SupabaseAuthSession;
    try {
      authSession = await signInWithSupabase(email, password);
    } catch (error) {
      if (authErrorCode(error) !== "invalid_credentials") throw error;
      const existing = await findAppUser(email);
      if (!existing?.passwordHash || existing.authUserId || !await bcrypt.compare(password, existing.passwordHash)) {
        return denied();
      }
      const created = await createSupabaseUser(email, password, { name: existing.name, college: existing.college });
      authSession = await signInWithSupabase(email, password);
      if (!created.id || authSession.user?.id !== created.id) return denied();
    }

    if (!authSession.access_token || !authSession.refresh_token) return denied();
    const user = await linkAuthUser(authSession.user, email, password);
    if (!user) return denied();
    const response = NextResponse.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
    setSessionCookies(response, authSession);
    return response;
  } catch (error) {
    const code = authErrorCode(error);
    const status = getSupabaseAuthErrorStatus(error);
    if (status === 429) return NextResponse.json({ error: "Too many login attempts. Try again later." }, { status: 429 });
    if (code === "email_not_confirmed") return NextResponse.json({ error: "Confirm your email before signing in." }, { status: 403 });
    if (["invalid_credentials", "email_exists", "user_already_exists", "user_banned"].includes(code)) return denied();
    alertAdmin("auth");
    console.warn("Login failed", { code, status });
    return NextResponse.json({ error: "Authentication service is temporarily unavailable." }, { status: 503 });
  }
}
