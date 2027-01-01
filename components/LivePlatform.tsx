"use client";

import { createContext, useContext, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

const Brand = createContext("ADAM");
export const useBrand = () => useContext(Brand);

export default function LivePlatform({ children, name, seconds }: {
  children: React.ReactNode; name: string; seconds: number;
}) {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    // Leave editors, checkout sessions and uploads alone.
    if (!/^\/(?:dashboard|admin(?:\/hackathons\/[^/]+)?|hackathons(?:\/[^/]+(?:\/leaderboard)?)?)?$/.test(path)) return;
    const refresh = () => {
      if (!document.querySelector("dialog[open]") && document.visibilityState === "visible" && navigator.onLine && !document.querySelector("[data-checkout-busy]")) {
        router.refresh();
      }
    };
    const timer = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [path, router, seconds]);
  return <Brand.Provider value={name}>{children}</Brand.Provider>;
}
