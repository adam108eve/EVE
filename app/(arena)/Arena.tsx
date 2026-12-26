"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import Icon from "@/components/ArenaIcon";
import { useBrand } from "@/components/LivePlatform";
import LogoutButton from "./dashboard/LogoutButton";

const explore = [
  ["/dashboard", "Dashboard", "home"],
  ["/dashboard#hackathons", "Your quests", "layers"],
  ["/dashboard#submissions", "Submissions", "upload"],
  ["/hackathons", "Hackathons", "trophy"],
] as const;
const manage = [
  ["/admin", "Admin panel", "grid"],
  ["/admin/announcements/new", "Post announcement", "bell"],
  ["/admin/settings", "Platform settings", "settings"],
] as const;

function subscribe(fn: () => void) {
  window.addEventListener("hashchange", fn);
  window.addEventListener("popstate", fn);
  return () => {
    window.removeEventListener("hashchange", fn);
    window.removeEventListener("popstate", fn);
  };
}

export default function Arena({ name, admin, inbox, children }: {
  name: string; admin: boolean; inbox: React.ReactNode; children: React.ReactNode;
}) {
  const path = usePathname();
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => "");
  const brand = useBrand();
  const [open, setOpen] = useState(false);
  const managing = path.startsWith("/admin");
  const destination = managing ? "/dashboard" : "/admin";
  const current = managing ? manage.find(([url]) => url === path) ?? manage[0]
    : path.startsWith("/hackathons") ? explore[3]
    : explore.find(([url]) => url === path + hash) ?? explore[0];
  const initials = name.trim().split(/\s+/).slice(0,2).map(p => p.charAt(0)).join("").toUpperCase();

  function item([href, label, icon]: typeof explore[number] | typeof manage[number]) {
    const active = current[0] === href;
    return <Link key={href} href={href} aria-current={active ? "page" : undefined}
      onClick={() => setOpen(false)}
      className={"flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors " +
        (active ? "bg-gray-800 font-medium text-white" : "text-gray-300 hover:bg-gray-800 hover:text-white")}>
      <Icon name={icon} className={"size-[18px] " + (active ? "text-amber-400" : "text-gray-400")} />{label}
    </Link>;
  }
  return <div className="arena min-h-screen lg:flex print:block" onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    <aside className="shrink-0 border-gray-800 bg-gray-900 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[248px] lg:flex-col lg:overflow-y-auto lg:border-r print:hidden">
      <div className="flex h-[60px] shrink-0 items-center justify-between px-5">
        <Link href="/dashboard" onClick={() => setOpen(false)} className="flex min-w-0 items-center gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-amber-500 font-bold text-stone-950">{brand.charAt(0).toUpperCase()}</span>
          <span className="truncate font-semibold tracking-tight text-white">{brand} <span className="px-1 text-gray-500">/</span> Arena</span>
        </Link>
        <button type="button" onClick={() => setOpen(!open)} aria-label="Navigation" aria-expanded={open} aria-controls="arena-nav" className="p-2 lg:hidden"><Icon name="menu" className="size-5" /></button>
      </div>
      <div id="arena-nav" className={(open ? "flex" : "hidden") + " flex-1 flex-col lg:flex"}>
        <Link href={managing ? "/admin/hackathons/new" : "/hackathons"} onClick={() => setOpen(false)}
          className="mx-4 my-4 flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2.5 text-sm font-semibold text-stone-950 hover:bg-amber-400">
          <Icon name="spark" className="size-4" />{managing ? "New hackathon" : "Find a hackathon"}
        </Link>
        <nav aria-label="Main navigation" className="space-y-1 px-3 pb-5">
          {explore.map(item)}
          {admin && <><p className="mt-5 border-t border-gray-700/60 px-3 pt-5 pb-2 text-xs font-medium uppercase tracking-widest text-gray-400">Administration</p>{manage.map(item)}</>}
        </nav>
        <div className="mt-auto flex items-center gap-2.5 border-t border-gray-800 p-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-full border border-amber-400/25 bg-amber-400/10 text-sm text-amber-200">{initials}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-sm">{name}</p><p className="text-xs text-gray-400">{admin ? "Platform admin" : "Participant"}</p></div>
          <LogoutButton />
        </div>
      </div>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="flex h-[60px] items-center gap-3 border-y border-gray-800 px-5 text-sm lg:border-t-0 lg:px-8 print:hidden">
        <Icon name={current[2]} className="size-4 shrink-0 text-amber-400" />
        <span className="min-w-0 truncate text-gray-200">{current[1]}</span>
        <div className="ml-auto">{inbox}</div>
        {admin && <Link href={destination} onClick={() => setOpen(false)} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-gray-700 px-3 py-2 text-amber-300 hover:bg-gray-800">
          {managing ? "Dashboard" : "Admin panel"} <Icon name="arrow" className="size-4" />
        </Link>}
      </header>
      {children}
    </div>
  </div>;
}
