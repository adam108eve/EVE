// Do not permit production server requests with a legacy project-wide JWT.
// This is a release guard, not revocation of previously issued credentials.
export function assertProductionServiceKey(key: string | undefined) {
  if (process.env.NODE_ENV === "production" && !/^sb_secret_[A-Za-z0-9_-]+$/.test(key?.trim() ?? "")) {
    throw new Error("A dedicated Supabase secret key is required for production.");
  }
}

// Only legacy JWT keys can double as bearer tokens. Supabase verifies them.
export function supabaseHeaders(rawKey: string, accessToken?: string): Record<string, string> {
  const apikey = rawKey.trim().replace(/^(['"])(.*)\1$/, "$2");
  if (!apikey || /[\s"'\\]/.test(apikey)) throw new Error("Invalid Supabase API key format.");
  const headers: Record<string, string> = { apikey };
  if (accessToken !== undefined) {
    if (!accessToken.trim()) throw new Error("Missing Supabase session token.");
    headers.Authorization = `Bearer ${accessToken}`;
  } else if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(apikey)) {
    headers.Authorization = `Bearer ${apikey}`;
  }
  return headers;
}
