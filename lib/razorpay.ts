import { createHmac, timingSafeEqual } from "node:crypto";

export type RazorpayConfig = { keyId: string; keySecret: string };

export function getRazorpayConfig(): RazorpayConfig {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured.");
  return { keyId, keySecret };
}

export function safeHexEqual(actual: string, expected: string): boolean {
  if (!/^[a-f0-9]+$/i.test(actual) || !/^[a-f0-9]+$/i.test(expected) || actual.length !== expected.length || actual.length % 2 !== 0) {
    return false;
  }
  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}

export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  const expected = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeHexEqual(signature, expected);
}

export function verifyWebhookSignature(rawBody: Buffer, signature: string, webhookSecret: string): boolean {
  const expected = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  return safeHexEqual(signature, expected);
}

export async function razorpayRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { keyId, keySecret } = getRazorpayConfig();
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: authorization,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as T | { error?: { description?: string } } | null;
  if (!response.ok || !payload) {
    const message = payload && typeof payload === "object" && "error" in payload ? payload.error?.description : undefined;
    throw new Error(message ?? "Razorpay request failed.");
  }
  return payload as T;
}

export async function refundPayment(paymentId: string, amountPaise: number): Promise<"REFUNDED" | "REFUNDING"> {
  const refund = await razorpayRequest<{ status?: string }>(`/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: "POST",
    headers: { "X-Refund-Idempotency": `registration-${paymentId}` },
    body: JSON.stringify({ amount: amountPaise }),
  });
  return refund.status === "processed" ? "REFUNDED" : "REFUNDING";
}
