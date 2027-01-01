"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useTransition } from "react";

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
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
  paymentMode,
}: {
  hackathonId: string;
  status: string;
  registrationFeePaise: number;
  paymentMode: "test" | "live" | null;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [pending, startTransition] = useTransition();
  const [expired,setExpired]=useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [error, setError] = useState("");
  const [checkoutReady, setCheckoutReady] = useState(false);

  if (status === "ENDED") return null;
  if (registrationFeePaise > 0 && !paymentMode) {
    return <p className="text-sm text-amber-300">Paid registration is temporarily unavailable.</p>;
  }

  async function handleRegister() {
    if (loading || pending || unconfirmed) return;
    setLoading(true);
    setError("");
    try {
      if (registrationFeePaise === 0) {
        const response = await fetch(`/api/hackathons/${hackathonId}/register`, { method: "POST" });
        if(response.status===401){setExpired(true);setLoading(false);return;}
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Registration failed.");
        startTransition(()=>router.refresh());
        setLoading(false);
        return;
      }

      if (!checkoutReady || !window.Razorpay) throw new Error("Payment checkout is still loading. Try again in a moment.");
      const orderResponse = await fetch(`/api/hackathons/${hackathonId}/payment-order`, { method: "POST" });
      if(orderResponse.status===401){setExpired(true);setLoading(false);return;}
      const order = await orderResponse.json();
      if (!orderResponse.ok) throw new Error(order.error ?? "Could not start payment.");

      if (order.amountPaise !== registrationFeePaise || !order.keyId.startsWith("rzp_" + paymentMode + "_")) {
        throw new Error("Checkout details changed. Refresh the page before paying.");
      }
      const checkout = new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        name: "adam",
        description: order.hackathonTitle,
        handler: async (paymentResponse) => {
          try {
            const verifyResponse = await fetch(`/api/hackathons/${hackathonId}/verify-payment`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(paymentResponse),
            });
            const result = await verifyResponse.json();
            if (!verifyResponse.ok) {
              setUnconfirmed(true);
              setError(result.error ?? "Check your dashboard before attempting another payment.");
            }
            startTransition(()=>router.refresh());
          } catch {
            setUnconfirmed(true);
            setError("Payment confirmation was interrupted. Check your dashboard before paying again.");
          } finally {
            setLoading(false);
          }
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
    <div className="stack" data-checkout-busy={loading || pending ? "true" : undefined}>
      {registrationFeePaise > 0 && paymentMode === "test" && (
        <p className="mb-2 text-xs text-amber-300">Test checkout · No real charge. Starting checkout does not reserve a place.</p>
      )}
      {registrationFeePaise > 0 && paymentMode === "test" && (
        <Script
          src="https://checkout.razorpay.com/v1/checkout.js"
          strategy="afterInteractive"
          onReady={() => setCheckoutReady(true)}
          onError={() => setError("Could not load Razorpay checkout.")}
        />
      )}
      {error && <p role="alert" className="text-red-400 text-xs mb-1 max-w-xs">{error}</p>}
      {expired ? <Link className="btn secondary" href={"/login?redirect="+encodeURIComponent("/hackathons/"+hackathonId)}>Session expired · Sign in again</Link> : unconfirmed ? <Link className="btn secondary" href="/dashboard#hackathons">Check my registrations</Link> : <button
        onClick={handleRegister}
        disabled={loading || pending || (registrationFeePaise > 0 && !checkoutReady)}
        className="bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 text-sm px-6 py-1.5 rounded-lg font-medium transition-colors"
      >
        {loading || pending ? "Processing..." : registrationFeePaise > 0 && paymentMode !== "test" ? "Test checkout unavailable" : registrationFeePaise > 0 ? `Test payment ₹${(registrationFeePaise / 100).toFixed(2)} & Register` : "Register Now"}
      </button>}
    </div>
  );
}
