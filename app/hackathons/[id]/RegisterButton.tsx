"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useState } from "react";

type RazorpayResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  handler: (response: RazorpayResponse) => void | Promise<void>;
  modal: { ondismiss: () => void };
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => {
      open: () => void;
      on: (event: string, handler: (response: { error?: { description?: string } }) => void) => void;
    };
  }
}

export default function RegisterButton({
  hackathonId,
  status,
  registrationFeePaise,
}: {
  hackathonId: string;
  status: string;
  registrationFeePaise: number;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [checkoutReady, setCheckoutReady] = useState(false);

  if (status === "ENDED") return null;

  async function handleRegister() {
    setLoading(true);
    setError("");
    try {
      if (registrationFeePaise === 0) {
        const res = await fetch(`/api/hackathons/${hackathonId}/register`, { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Registration failed.");
        router.refresh();
        return;
      }

      if (!checkoutReady || !window.Razorpay) throw new Error("Payment checkout is still loading. Try again in a moment.");

      const orderResponse = await fetch(`/api/hackathons/${hackathonId}/payment-order`, { method: "POST" });
      const order = await orderResponse.json();
      if (!orderResponse.ok) throw new Error(order.error ?? "Could not start payment.");

      const checkout = new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        name: "ADAM Hackathons",
        description: order.hackathonTitle,
        handler: async (response) => {
          const verifyResponse = await fetch(`/api/hackathons/${hackathonId}/verify-payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(response),
          });
          const result = await verifyResponse.json();
          if (!verifyResponse.ok) {
            setError(result.error ?? "Payment could not be verified. If money was deducted, contact the organizer.");
            setLoading(false);
            return;
          }
          router.refresh();
        },
        modal: { ondismiss: () => setLoading(false) },
      });
      checkout.on("payment.failed", (response) => {
        setError(response.error?.description ?? "Payment failed. Please try again.");
        setLoading(false);
      });
      checkout.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
      setLoading(false);
    }
  }

  return (
    <div className="text-right">
      {registrationFeePaise > 0 && (
        <Script
          src="https://checkout.razorpay.com/v1/checkout.js"
          strategy="afterInteractive"
          onReady={() => setCheckoutReady(true)}
          onError={() => setError("Could not load Razorpay checkout.")}
        />
      )}
      {error && <p className="text-red-400 text-xs mb-1 max-w-xs">{error}</p>}
      <button
        onClick={handleRegister}
        disabled={loading || (registrationFeePaise > 0 && !checkoutReady)}
        className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 text-sm px-6 py-1.5 rounded-lg font-medium transition-colors"
      >
        {loading
          ? "Processing..."
          : registrationFeePaise > 0
          ? `Pay ₹${(registrationFeePaise / 100).toFixed(2)} & Register`
          : "Register Now"}
      </button>
    </div>
  );
}
