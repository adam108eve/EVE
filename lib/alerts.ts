import { after } from "next/server";
import { dbRpc, dbSelect } from "./supabase-db";

const titles = {
  storage: "Submission storage failure",
  admin: "Admin changes recorded",
  downloads: "High ZIP download volume",
  database: "Database service failure",
  login: "Repeated failed sign-ins",
  blocked: "Rate limit reached",
  auth: "Authentication or recovery service error",
  payment: "Payment processing failure",
  refund: "Refund or reconciliation needs review",
};

type Kind = keyof typeof titles;
const threshold = (kind: Kind) => kind === "login" ? 5 : kind === "downloads" ? 20 : 1;
let lastFallback = 0;
export function alertAdmin(kind: Kind) {
  try {
    after(() => recordAlert(kind));
  } catch {
    // A missing background scheduler must never change a login or webhook response.
    console.error("Security alert scheduler unavailable", kind);
  }
}

export async function recordAlert(kind: Kind) {
  try {
    let count: number;
    try {
      count = Number(await dbRpc("consume_rate_limit", {
        p_key: "monitor:" + kind, p_window_ms: 86400000,
      }));
    } catch {
      // Database outages also break the shared counter. Bound fallback alerts per instance.
      console.error("Security counter unavailable", kind);
      if (Date.now() - lastFallback < 300000) return;
      lastFallback = Date.now();
      kind = "database";
      count = 1;
    }
    if (count !== threshold(kind)) return;
    console.warn("EVE security alert", kind);
    const { RESEND_API_KEY, SECURITY_ALERT_FROM, ADMIN_EMAIL } = process.env;
    if (!RESEND_API_KEY || !SECURITY_ALERT_FROM || !ADMIN_EMAIL) return;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: "Bearer " + RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: SECURITY_ALERT_FROM, to: [ADMIN_EMAIL],
        subject: "EVE - " + titles[kind], text: "Check the EVE admin panel and Vercel logs." }),
    });
    if (!result.ok) console.error("Alert delivery failed", result.status);
  } catch { console.error("Security monitoring unavailable", kind); }
}

export async function readAlerts() {
  const rows = await dbSelect<{key:string; count:number}>("rate_limit_counters", {
    select: "key,count", key: "like.monitor:*", reset_at: "gt." + new Date().toISOString(),
  }, AbortSignal.timeout(3000));
  return (Object.keys(titles) as Kind[]).flatMap(kind => {
    const count = rows.find(row => row.key === "monitor:" + kind)?.count ?? 0;
    return count >= threshold(kind) ? [titles[kind] + " (" + count + ")"] : [];
  });
}
