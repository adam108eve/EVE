"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LogoutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const [failed, setFailed] = useState(false);

  async function logout() {
    setLoading(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      router.push("/login");
      router.refresh();
    } catch {
      setFailed(true);
      setLoading(false);
    }
  }

  return <button type="button" onClick={logout} disabled={loading} className="shrink-0 rounded-md px-2 py-1 text-xs text-gray-400 transition-colors hover:bg-gray-800 hover:text-white disabled:opacity-50">{loading ? "Signing out…" : failed ? "Retry sign out" : "Sign out"}</button>;
}
