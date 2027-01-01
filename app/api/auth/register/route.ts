import { readJson } from "@/lib/requestBody";
import { alertAdmin } from "@/lib/alerts";
import { clientIp } from "@/lib/limits";
import { NextRequest, NextResponse } from "next/server";
import { dbInsert, dbOne } from "@/lib/supabase-db";
import { setSessionCookies } from "@/lib/auth";
import { registerSchema } from "@/lib/validations";
import { authErrorCode, testSignupsEnabled, getSupabaseAuthErrorStatus, signUpWithSupabase } from "@/lib/supabase-auth";
import { rateLimit } from "@/lib/rateLimit";

type NewUser = { id: string; name: string; email: string; role: "USER" };

export async function POST(req: NextRequest) {
  let stage = "rate_limit";
  try {
    const ip = clientIp(req.headers);
    const testing = testSignupsEnabled();
    const windowSeconds = testing ? 60 : 3600;
    const { allowed } = await rateLimit(`register:${testing ? "test:" : ""}${ip}`, testing ? 30 : 10, windowSeconds * 1000);
    if (!allowed) alertAdmin("blocked");
    if (!allowed) return NextResponse.json({
      error: testing ? "Too many signups at once. Try again in a minute." : "Too many signup attempts. Try again in an hour.",
    }, { status: 429, headers: { "Retry-After": String(windowSeconds) } });

    let body: unknown;
    try {
      body = await readJson(req, 8192);
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
    }

    const { name, password, college } = parsed.data;
    const email = parsed.data.email.trim().toLowerCase();
    stage = "user_lookup";
    const existing = await dbOne<{ id: string }>("users", { email }, "id");
    if (existing || email === process.env.ADMIN_EMAIL?.trim().toLowerCase()) return NextResponse.json({ error: "Email already registered." }, { status: 409 });

    stage = "auth_signup";
    const authResult = await signUpWithSupabase(email, password, { name, college: college || null });
    if (!authResult.user?.id || authResult.user.email?.toLowerCase() !== email) {
      throw new Error("Invalid signup response.");
    }
    if (!authResult.access_token && !authResult.refresh_token && !testing) {
      // Wait for a proven session before inserting any profile, including masked duplicates.
      return NextResponse.json({ confirmationRequired: true }, { status: 202 });
    }
    if (!authResult.access_token || !authResult.refresh_token || authResult.user.identities?.length === 0) {
      throw new Error("Incomplete signup session.");
    }

    stage = "profile_insert";
    const user = await dbInsert<NewUser>("users", {
      authUserId: authResult.user.id, name, email, passwordHash: null, college: college || null, role: "USER",
    });
    const response = NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      confirmationRequired: false,
    }, { status: 201 });
    setSessionCookies(response, authResult);
    return response;
  } catch (error) {
    const status = getSupabaseAuthErrorStatus(error);
    const code = authErrorCode(error);
    console.warn("Signup failed", { stage, status, code });
    if (status === 429) {
      const emailLimit = code === "over_email_send_rate_limit";
      return NextResponse.json({ error: emailLimit
        ? "Confirmation email limit reached. Try again in an hour."
        : "Too many signup requests. Wait a minute and try signing in first.",
      }, { status: 429, headers: { "Retry-After": emailLimit ? "3600" : "60" } });
    }
    if (["23505", "email_exists", "user_already_exists"].includes(code)) {
      return NextResponse.json({ error: "Email already registered. Try signing in." }, { status: 409 });
    }
    if (stage === "auth_signup" && ["weak_password", "email_address_invalid", "validation_failed"].includes(code)) {
      return NextResponse.json({ error: code === "weak_password" ? "Please use a stronger password." : "Check your email address and password." }, { status: 400 });
    }
    alertAdmin("auth");
    // An ambiguous insert failure may already have committed. Login can finish the profile.
    return NextResponse.json({ error: stage === "profile_insert"
      ? "Could not finish your profile. Try signing in to continue."
      : "Account creation is temporarily unavailable. Try signing in if you already submitted the form.",
    }, { status: 503 });
  }
}
