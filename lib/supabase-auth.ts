import { assertProductionServiceKey, supabaseHeaders } from "./supabase-headers";

export type SupabaseAuthUser = {
  app_metadata?: { test_signup?: boolean };
  id: string;
  email?: string;
  user_metadata?: { name?: string; college?: string };
  identities?: Array<{ id: string; provider: string }>;
};

export type SupabaseAuthSession = {
  user: SupabaseAuthUser;
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
};

function config() {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  assertProductionServiceKey(serviceKey);
  if (!url || !anonKey || !serviceKey) {
    throw new Error("SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY are required for Supabase Auth.");
  }
  return { url: url.replace(/\/$/, ""), anonKey, serviceKey };
}

async function authRequest<T>(path: string, key: string, body: unknown): Promise<T> {
  const { url } = config();
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method: "POST",
    headers: { ...supabaseHeaders(key), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000), redirect: "error", cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof result.message === "string" ? result.message : "Supabase Auth request failed.";
    const error = new Error(message) as Error & { status?: number; code?: string };
    error.status = response.status;
    const code = typeof result.code === "string" ? result.code : typeof result.error_code === "string" ? result.error_code : undefined;
    if (code && /^[a-z0-9_-]{1,64}$/i.test(code)) error.code = code;
    throw error;
  }
  return result as T;
}

export async function signInWithSupabase(email: string, password: string) {
  const { anonKey } = config();
  return authRequest<SupabaseAuthSession>("token?grant_type=password", anonKey, { email, password });
}

export async function refreshSupabaseSession(refreshToken: string) {
  const { anonKey } = config();
  return authRequest<SupabaseAuthSession>("token?grant_type=refresh_token", anonKey, { refresh_token: refreshToken });
}

export async function getSupabaseUser(accessToken: string): Promise<SupabaseAuthUser | null> {
  const { url, anonKey } = config();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: supabaseHeaders(anonKey, accessToken),
    signal: AbortSignal.timeout(10000), redirect: "error", cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Could not validate Supabase Auth session.");
  return response.json() as Promise<SupabaseAuthUser>;
}

export async function signOutSupabase(accessToken: string) {
  const { url, anonKey } = config();
  const response = await fetch(`${url}/auth/v1/logout`, {
    method: "POST",
    headers: supabaseHeaders(anonKey, accessToken),
    signal: AbortSignal.timeout(10000), redirect: "error", cache: "no-store",
  });
  if (!response.ok && response.status !== 401) throw new Error("Could not sign out of Supabase Auth.");
}

export async function signUpWithSupabase(
  email: string,
  password: string,
  metadata: { name: string; college: string | null }
): Promise<SupabaseAuthSession> {
  const { anonKey } = config();
  if (testSignupsEnabled()) {
    // Create only. Never confirm or change an existing identity by email.
    const created = await createSupabaseUser(email, password, metadata, true);
    if (!created.id || created.email?.toLowerCase() !== email || !created.app_metadata?.test_signup) {
      throw new Error("Invalid test identity.");
    }
    const session = await signInWithSupabase(email, password);
    if (session.user?.id !== created.id || !session.user.app_metadata?.test_signup ||
        !session.access_token || !session.refresh_token) throw new Error("Invalid test session.");
    return session;
  }

  const result = await authRequest<SupabaseAuthSession | SupabaseAuthUser>("signup", anonKey, {
    email,
    password,
    data: metadata,
  });
  // GoTrue returns a bare user when it needs email confirmation.
  return "user" in result ? result : { user: result };
}

export async function createSupabaseUser(
  email: string,
  password: string,
  metadata: { name: string; college: string | null },
  testSignup = false
) {
  const { serviceKey } = config();
  return authRequest<SupabaseAuthUser>("admin/users", serviceKey, {
    email,
    password,
    email_confirm: true,
    ...(testSignup ? { app_metadata: { test_signup: true } } : {}),
    user_metadata: metadata,
  });
}

export function testSignupsEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.TEST_SIGNUPS === "true";
}

export function canUseIdentity(user: SupabaseAuthUser, role: string) {
  return !user.app_metadata?.test_signup || (testSignupsEnabled() && role === "USER");
}

export function authErrorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error &&
    typeof error.code === "string" && /^[a-z0-9_-]{1,64}$/i.test(error.code) ? error.code : "";
}

export function getSupabaseAuthErrorStatus(error: unknown) {
  return error && typeof error === "object" && "status" in error && typeof error.status === "number"
    ? error.status
    : null;
}

export async function requestRecovery(email: string, challenge: string) {
  const redirect = encodeURIComponent("https://eve-snowy.vercel.app/login");
  await authRequest("recover?redirect_to=" + redirect, config().anonKey, {
    email, code_challenge: challenge, code_challenge_method: "s256",
  });
}

export async function changeRecoveredPassword(code: string, verifier: string, password: string) {
  const { url, anonKey } = config();
  const session = await authRequest<SupabaseAuthSession>("token?grant_type=pkce", anonKey, {
    auth_code: code, code_verifier: verifier,
  });
  if (!session.access_token || !session.user?.id) throw new Error("Invalid recovery session");
  try {
    const response = await fetch(url + "/auth/v1/user", {
      method: "PUT", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { ...supabaseHeaders(anonKey, session.access_token), "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!response.ok) throw new Error("Password update rejected");
  } finally {
    await signOutSupabase(session.access_token);
  }
}
