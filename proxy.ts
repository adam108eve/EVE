import { policy } from "@/lib/policy";
import { decodeJwt } from "jose";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAuthErrorStatus, refreshSupabaseSession } from "@/lib/supabase-auth";
import { isSameOriginRequest } from "@/lib/requestSecurity";

function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    maxAge,
    path: "/",
  };
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Use the existing exact Supabase redirect without adding a new trusted destination.
  const code = req.nextUrl.searchParams.get("code");
  if (pathname === "/login" && req.method === "GET" && code && /^[\w-]{20,256}$/.test(code)) {
    const destination = new URL("/recover", req.url);
    destination.searchParams.set("code", code);
    const redirect = NextResponse.redirect(destination);
    redirect.headers.set("Cache-Control", "no-store");
    redirect.headers.set("Referrer-Policy", "no-referrer");
    return redirect;
  }
  const razorpayWebhook = pathname === "/api/webhooks/razorpay";
  if (pathname.startsWith("/api/") && !razorpayWebhook && !isSameOriginRequest(req.method, req.headers.get("origin"), req.url)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const accessToken = req.cookies.get("session")?.value;
  const refreshToken = req.cookies.get("refresh_token")?.value;
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const csp = policy(nonce);
  function forward() {
    const headers = new Headers(req.headers);
    headers.set("Content-Security-Policy", csp);
    headers.set("x-nonce", nonce);
    const result = NextResponse.next({ request: { headers } });
    result.headers.set("Content-Security-Policy", csp);
    if (pathname === "/recover") {
      result.headers.set("Referrer-Policy", "no-referrer");
      result.headers.set("Cache-Control", "no-store");
    }
    return result;
  }
  let response: NextResponse;

  if (refreshToken) {
    let expiresAt = 0;
    try {
      expiresAt = accessToken ? Number(decodeJwt(accessToken).exp ?? 0) * 1000 : 0;
    } catch {
      expiresAt = 0;
    }

    // Refresh shortly before expiry so server pages and API handlers always
    // validate a live Supabase Auth access token.
    if (expiresAt < Date.now() + 60_000) {
      try {
        const session = await refreshSupabaseSession(refreshToken);
        if (!session.access_token || !session.refresh_token) throw new Error("Supabase Auth returned an incomplete session.");
        req.cookies.set("session", session.access_token);
        req.cookies.set("refresh_token", session.refresh_token);
        response = forward();
        response.cookies.set("session", session.access_token, sessionCookieOptions(session.expires_in ?? 3600));
        response.cookies.set("refresh_token", session.refresh_token, sessionCookieOptions(60 * 60 * 24 * 30));
      } catch (error) {
        const status = getSupabaseAuthErrorStatus(error);
        response = forward();
        if (status && status < 500) {
          response.cookies.set("session", "", sessionCookieOptions(0));
          response.cookies.set("refresh_token", "", sessionCookieOptions(0));
        }
      }
    } else {
      response = forward();
    }
  } else {
    response = forward();
  }

  const protectedPage = pathname.startsWith("/admin") || pathname.startsWith("/dashboard") ||
    (pathname.startsWith("/hackathons/") && pathname.includes("/submit"));
  const requestHasSession = Boolean(req.cookies.get("session")?.value);
  if (protectedPage && !requestHasSession) {
    return NextResponse.redirect(new URL(`/login?redirect=${encodeURIComponent(pathname)}`, req.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)"],
};
