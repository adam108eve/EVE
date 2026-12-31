"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

export type Notice = { key: string; title: string; body: string; href: string; at: string };
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("inbox-read", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("inbox-read", listener);
  };
}

export default function Inbox({ userId, items }: { userId: string; items: Notice[] }) {
  const storage = "notifications:" + userId;
  const seen = useSyncExternalStore(subscribe, () => {
    try { return localStorage.getItem(storage) ?? ""; } catch { return ""; }
  }, () => "");
  const read = new Set(seen.split("|"));
  const count = items.filter(item => !read.has(item.key)).length;
  function mark() {
    try {
      localStorage.setItem(storage, items.map(item => item.key).join("|"));
      window.dispatchEvent(new Event("inbox-read"));
    } catch { /* Browsers can block access to storage. */ }
  }
  return <details onKeyDown={e=>{if(e.key==="Escape"){e.currentTarget.open=false;e.currentTarget.querySelector("summary")?.focus()}}} className="relative z-40 text-sm">
    <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg p-2 text-gray-300 hover:bg-gray-800" aria-label={"Notifications, " + count + " unread"}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
        <path d="M5 10a7 7 0 0 1 14 0v4l2 4H3l2-4zM10 21h4" /></svg>
      <span aria-live="polite" className="text-amber-400">{count || ""}</span>
    </summary>
    <div className="absolute right-0 top-full mt-2 max-h-[65vh] w-[min(340px,88vw)] overflow-auto rounded-xl border border-gray-700 bg-gray-900 shadow-xl max-sm:fixed max-sm:inset-x-3 max-sm:top-16 max-sm:w-auto">
      <div className="flex justify-between border-b border-gray-800 px-4 py-3"><strong>Notifications</strong>
        {!!count && <button className="text-amber-400" onClick={mark}>Mark all read</button>}</div>
      {!items.length && <p className="p-5 text-gray-400">No updates yet.</p>}
      {items.map(item => <Link onClick={e=>e.currentTarget.closest("details")?.removeAttribute("open")} key={item.key} href={item.href} className="block break-words border-b border-gray-800 p-4 hover:bg-gray-800">
        <p className={read.has(item.key) ? "text-gray-400" : "text-amber-300"}>{item.title}</p>
        <p className="mt-1 whitespace-pre-wrap text-xs text-gray-300">{item.body}</p>
      </Link>)}
    </div>
  </details>;
}
