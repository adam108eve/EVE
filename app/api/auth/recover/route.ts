import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { boundedBody, clientIp } from "@/lib/limits";
import { rateLimit } from "@/lib/rateLimit";
import { clearSessionCookies } from "@/lib/auth";
import { requestRecovery, changeRecoveredPassword } from "@/lib/supabase-auth";
import { alertAdmin, recordAlert } from "@/lib/alerts";

const input = z.union([
  z.strictObject({ email: z.string().trim().max(254).email().toLowerCase() }),
  z.strictObject({ code: z.string().regex(/^[\w-]{20,256}$/), password: z.string().min(8).max(100) }),
]);
const cookie = "__Host-eve-recovery";
const options = { httpOnly: true, secure: true, sameSite: "strict" as const, path: "/" };

export async function POST(req: NextRequest) {
  const failure = (status: number) => NextResponse.json({ ok: false }, { status });
  try {
    if (!(await rateLimit("recover:" + clientIp(req.headers), 6, 600000)).allowed) {
      alertAdmin("blocked");
      return failure(429);
    }
    const parsed = input.safeParse(await boundedBody(req, 4096).then(b => JSON.parse(b.toString())).catch(() => null));
    if (!parsed.success) return failure(400);
    const result = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    if ("email" in parsed.data) {
      const { email } = parsed.data;
      const verifier = randomBytes(48).toString("base64url");
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      if ((await rateLimit("recover-email:" + email, 3, 3600000)).allowed) {
        after(async () => {
          try { await requestRecovery(email, challenge); }
          catch { await recordAlert("auth"); }
        });
      }
      result.cookies.set(cookie, verifier, { ...options, maxAge: 3600 });
    } else {
      const verifier = req.cookies.get(cookie)?.value;
      if (!verifier || !/^[\w-]{64}$/.test(verifier)) return failure(400);
      try { await changeRecoveredPassword(parsed.data.code, verifier, parsed.data.password); }
      catch { return failure(400); }
      clearSessionCookies(result);
      result.cookies.set(cookie, "", { ...options, maxAge: 0 });
    }
    return result;
  } catch {
    alertAdmin("auth");
    return failure(503);
  }
}
