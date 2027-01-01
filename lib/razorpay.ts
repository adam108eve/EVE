import { createHmac, timingSafeEqual } from "node:crypto";

export type RazorpayConfig = { keyId: string; keySecret: string };

export function checkoutMode(): "test" | "live" | null {
  const id = process.env.RAZORPAY_KEY_ID?.trim();
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const webhook = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!id || !secret || !webhook || webhook === secret) return null;
  if (id.startsWith("rzp_test_")) return "test";
  // This deployment is intentionally test-only, regardless of signup settings.
  return null;
}

export function getRazorpayConfig(): RazorpayConfig {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret || !checkoutMode()) throw new Error("Razorpay is not configured.");
  return { keyId, keySecret };
}

function safeHexEqual(actual: string, expected: string): boolean {
  if (!/^[a-f0-9]+$/i.test(actual) || !/^[a-f0-9]+$/i.test(expected) || actual.length !== expected.length || actual.length % 2 !== 0) return false;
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

export class RazorpayResponseError extends Error {
  constructor(readonly status: number) {
    super("Razorpay request failed.");
  }
}

export async function razorpayRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { keyId, keySecret } = getRazorpayConfig();
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    signal: AbortSignal.timeout(6000),
    redirect: "error",
    ...init,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as T | { error?: { description?: string } } | null;
  if (!response.ok || !payload) {
    throw new RazorpayResponseError(response.status);
  }
  return payload as T;
}

export async function refundPayment(paymentId: string, amountPaise: number): Promise<"REFUNDED" | "REFUNDING"> {
  const refund = await razorpayRequest<{ payment_id: string; amount: number; currency: string; status: string }>(
    "/payments/" + encodeURIComponent(paymentId) + "/refund", {
      method: "POST",
      headers: { "X-Refund-Idempotency": "registration-" + paymentId },
      body: JSON.stringify({ amount: amountPaise }),
    });
  if (refund.payment_id !== paymentId || refund.amount !== amountPaise || refund.currency !== "INR" ||
      !["processed", "pending"].includes(refund.status)) throw new Error("REFUND_UNCONFIRMED");
  return refund.status === "processed" ? "REFUNDED" : "REFUNDING";
}
