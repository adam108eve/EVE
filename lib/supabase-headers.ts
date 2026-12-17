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
