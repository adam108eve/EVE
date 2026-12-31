"use client";

import Link from "next/link";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";

export default function Recovery() {
  return <Suspense><Form /></Suspense>;
}

function Form() {
  const code = useSearchParams().get("code");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  return <main className="mx-auto mt-20 max-w-md rounded-2xl border border-gray-800 bg-gray-900 p-8">
    <h1 className="mb-4 text-2xl font-semibold">{code ? "Choose a new password" : "Reset your password"}</h1>
    {!done && <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      const value = new FormData(event.currentTarget).get("value");
      try {
        const response = await fetch("/api/auth/recover", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(code ? { code, password: value } : { email: value }),
        });
        if (!response.ok) {
          setMessage(response.status === 429 ? "Too many attempts. Try again later." :
            code ? "Reset failed. Request a fresh link and open it in the same browser." : "Could not start recovery. Try again later.");
          return;
        }
        setDone(true);
        setMessage(code ? "Password updated. Sign in again." :
          "If the account exists, check your email. Open the latest link in this browser within an hour.");
      } catch { setMessage("Connection failed. Try again."); }
      finally { setBusy(false); }
    }}>
      <label>{code ? "New password (8 to 100 characters)" : "Email address"}
        <input name="value" className="mt-2 mb-4 w-full rounded-lg border border-gray-700 p-3"
          type={code ? "password" : "email"} required minLength={code ? 8 : 3}
          maxLength={code ? 100 : 254} autoComplete={code ? "new-password" : "email"} />
      </label>
      <button disabled={busy} className="w-full rounded-lg bg-amber-500 p-3 font-semibold text-black">
        {busy ? "Please wait..." : code ? "Save password" : "Send reset link"}
      </button>
    </form>}
    <p role="status" className="my-4 text-sm">{message}</p>
    <Link href="/login" className="text-amber-400">Back to sign in</Link>
  </main>;
}
