const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Require browser state-changing requests to originate from this app's origin. */
export function isSameOriginRequest(method: string, origin: string | null, requestUrl: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  if (!origin || origin === "null") return false;

  try {
    return new URL(origin).origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}
