import { createHmac } from "node:crypto";
import { dbRpc } from "@/lib/supabase-db";

function digestKey(key: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret.length < 32) throw new Error("SUPABASE_SERVICE_ROLE_KEY must be configured before rate limiting.");
  return createHmac("sha256", secret).update(key).digest("hex");
}

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number }> {
  const hashedKey = digestKey(key);
  const count = Number(await dbRpc<number>("consume_rate_limit", { p_key: hashedKey, p_window_ms: windowMs }));
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}
