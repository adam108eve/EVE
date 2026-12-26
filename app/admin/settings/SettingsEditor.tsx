"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { platformSchema, prizeFor, rupees, type Platform } from "@/lib/platform";

const fields = {
  name: "Platform name", label: "Homepage label", headline: "Headline", accent: "Highlighted line",
  intro: "Introduction", explore: "Browse button", signup: "Signup button", footer: "Footer",
  recognition: "Recognition label", badge: "Achievement title", goal: "Goal", tagline: "Closing line",
};
const input = "mt-1.5 w-full rounded-lg border border-gray-700 bg-gray-950 px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none";
const card = "space-y-5 rounded-2xl border border-gray-800 bg-gray-900 p-5 sm:p-7";
const tabs = ["Homepage", "Prizes", "Recognition", "Live updates"];

export default function SettingsEditor({ site, revision, events, selected }: {
  selected?: string;
  site: Platform; revision: string | null; events: { id: string; title: string }[];
}) {
  const router = useRouter();
  const [draft, setDraft] = useState(site);
  const [version, setVersion] = useState(revision);
  const [active, setActive] = useState(selected ? 1 : 0);
  const [eventId, choose] = useState(selected ?? events[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const prize = prizeFor(draft, eventId);
  function update(change: Partial<Platform>) {
    setMessage("");
    setDraft({ ...draft, ...change });
  }
  function changePrize(change: Partial<typeof prize>) {
    update({ prizes: [...draft.prizes.filter(p => p.eventId !== eventId), { ...prize, ...change }] });
  }
  function textFields(keys: (keyof typeof fields)[]) {
    return <div className="grid gap-4 sm:grid-cols-2">{keys.map(key =>
      <label key={key} className={key === "intro" ? "sm:col-span-2" : ""}>{fields[key]}
        {key === "intro" ? <textarea rows={3} className={input} value={draft[key]} onChange={e => update({ [key]: e.target.value })} />
          : <input className={input} value={draft[key]} onChange={e => update({ [key]: e.target.value })} />}
      </label>)}</div>;
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = platformSchema.safeParse(draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return setMessage(issue.path.join(".") + " — " + issue.message);
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/platform", { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site: parsed.data, revision: version }) });
      const data = await res.json();
      if (!res.ok) return setMessage(data.error ?? "Could not publish.");
      setVersion(data.revision);
      setDraft(parsed.data);
      setMessage("Changes published.");
      router.refresh();
    } catch { setMessage("Save could not be confirmed. Check your connection."); }
    finally { setSaving(false); }
  }
  return <form onSubmit={save} className="space-y-5 text-sm text-gray-300">
    <div className="flex flex-wrap gap-2">{tabs.map((tab, i) =>
      <button type="button" key={tab} aria-pressed={i === active} onClick={() => setActive(i)}
        className={"rounded-full px-4 py-2 " + (active === i ? "bg-amber-400 text-black" : "bg-gray-800 hover:text-white")}>{tab}</button>)}</div>
    <fieldset disabled={saving} className={card}>
      <h2 className="text-xl text-white">{tabs[active]}</h2>
      {active === 0 && <>
        <div className="rounded-xl border border-amber-400/20 bg-gray-950 p-5 break-words">
          <p className="text-xs uppercase tracking-widest text-amber-400">{draft.name} · {draft.label}</p>
          <p className="my-3 text-3xl font-semibold text-white">{draft.headline} <span className="text-amber-400">{draft.accent}</span></p>
          <p>{draft.intro}</p>
        </div>
        {textFields(["name","label","headline","accent","intro","explore","signup","footer"])}
        {draft.highlights.map((h,i) => <div key={i} className="grid gap-3 sm:grid-cols-3">
          {(["title","desc"] as const).map(k => <label key={k} className={k === "desc" ? "sm:col-span-2" : ""}>
            {k === "title" ? "Highlight " + (i + 1) : "Description"}
            <textarea rows={2} className={input} value={h[k]} onChange={e => update({
              highlights: draft.highlights.map((item,j) => i === j ? { ...item, [k]: e.target.value } : item),
            })} /></label>)}
        </div>)}
      </>}
      {active === 1 && (eventId ? <>
        <label className="block">Hackathon<select className={input} value={eventId} onChange={e => choose(e.target.value)}>
          {events.map(event => <option key={event.id} value={event.id}>{event.title}</option>)}</select></label>
        <div className="flex items-center justify-between border-y border-gray-800 py-4">
          <span>Total prize pool</span><strong className="text-2xl text-amber-400">{rupees(prize.amounts.reduce((a,b) => a+b,0))}</strong>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">{prize.amounts.map((amount,i) =>
          <label key={i}>Rank {i+1} · INR<input className={input} type="number" min={0} max={10000000} step={1}
            value={Number.isNaN(amount) ? "" : amount} onChange={e => changePrize({ amounts: prize.amounts.map((n,j) => i === j ? e.target.valueAsNumber : n) })} /></label>)}</div>
        <label className="block">Additional winner reward (optional)<input className={input} maxLength={120} value={prize.reward}
          placeholder="Mentorship, equipment or credits" onChange={e => changePrize({ reward: e.target.value })} /></label>
        <p>Only real participants can earn prizes. Check the first three ranks before publishing results. Saving does not transfer money.</p>
      </> : <p>Create a hackathon first to configure prizes.</p>)}
      {active === 2 && <>
        {textFields(["recognition","badge","goal","tagline"])}
        <label className="block">Percentage of other ranked participants to outscore<input className={input} type="number" min={1} max={100} value={draft.threshold || ""}
          onChange={e => update({ threshold: Number(e.target.value) })} /></label>
        <label className="flex gap-3"><input type="checkbox" checked={draft.certificates} onChange={e => update({ certificates: e.target.checked })} />
          Generate printable achievement certificates</label>
        <p>Changes apply to all published results, including past events. Equal scores and generated entries do not count as people beaten.</p>
      </>}
      {active === 3 && <>
        <label className="block">Seconds between updates (5–120)<input className={input} type="number" min={5} max={120} value={draft.refresh || ""}
          onChange={e => update({ refresh: Number(e.target.value) })} /></label>
        <label className="flex gap-3"><input type="checkbox" checked={draft.notifications} onChange={e => update({ notifications: e.target.checked })} />
          Show participant notifications for announcements, event changes and published results</label>
      </>}
    </fieldset>
    <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-700 bg-gray-950 p-4">
      <p role="status" className="text-amber-200">{message || "All tabs save together."}</p>
      <button disabled={saving} className="rounded-lg bg-amber-400 px-5 py-2.5 font-medium text-black disabled:opacity-50">{saving ? "Saving…" : "Publish changes"}</button>
    </div>
  </form>;
}
