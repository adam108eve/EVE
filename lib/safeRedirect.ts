/** Return a same-origin path suitable for client-side navigation after login. */
const INTERNAL_ORIGIN = "https://internal.invalid";

export function safeRedirectPath(value: string | null): string {
  if (!value) return "/dashboard";

  try {
    const target = new URL(value, INTERNAL_ORIGIN);
    if (target.origin !== INTERNAL_ORIGIN || !target.pathname.startsWith("/") || target.pathname.startsWith("//")) return "/dashboard";
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return "/dashboard";
  }
}
