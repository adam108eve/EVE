"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { indiaTime, toInstant } from "@/lib/hackathonTiming";
import Link from "next/link";

interface HackathonFormProps {
  initialData?: {
    id?: string;
    isPilot: boolean;
    title: string;
    description: string;
    rules: string;
    startAt: string;
    endAt: string;
    status: string;
    prizePoolPaise: number;
    maxRealParticipants: number;
    registrationFeePaise: number;
  };
  isEdit?: boolean;
}

export default function HackathonForm({ initialData, isEdit }: HackathonFormProps) {
  const router = useRouter();
  const [form, setForm] = useState({
    title: initialData?.title ?? "",
    description: initialData?.description ?? "",
    rules: initialData?.rules ?? "",
    startAt: initialData?.startAt ? indiaTime(initialData.startAt) : "",
    endAt: initialData?.endAt ? indiaTime(initialData.endAt) : "",
    status: initialData?.status === "ENDED" ? "ENDED" : "LIVE",
    prizePoolRupees: String((initialData?.prizePoolPaise ?? 0) / 100),
    maxRealParticipants: initialData?.maxRealParticipants ?? 5,
    registrationFeeRupees: initialData ? String(initialData.registrationFeePaise / 100) : "0",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    const payload = {
      ...form,
      startAt: toInstant(form.startAt, initialData?.startAt),
      endAt: toInstant(form.endAt, initialData?.endAt),
      totalSlots: Number(form.maxRealParticipants),
      prizePoolPaise: Math.round(Number(form.prizePoolRupees) * 100),
      maxRealParticipants: Number(form.maxRealParticipants),
      registrationFeePaise: Math.round(Number(form.registrationFeeRupees) * 100),
    };

    try {
      const url = isEdit ? `/api/hackathons/${initialData?.id}` : "/api/hackathons";
      const method = isEdit ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = Object.values(data.error ?? {}).flat().find((value) => typeof value === "string");
        setError(typeof data.error === "string" ? data.error : message ?? "Failed to save hackathon.");
      } else {
        router.push("/admin");
        router.refresh();
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }

  const inputClass = "w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-amber-500";

  return (
    <main id="main" tabIndex={-1} className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6">
        <Link href="/admin" className="text-gray-500 hover:text-gray-300 text-sm">← Admin Panel</Link>
        <h1 className="text-2xl font-bold text-white mt-2">{isEdit ? "Edit Hackathon" : "Create Hackathon"}</h1>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 sm:p-8">
        {error && (
          <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg px-4 py-3 mb-6 text-sm">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="title" className="block text-sm font-medium text-gray-300 mb-1.5">Title</label>
            <input id="title" type="text" required value={form.title} onChange={e => setForm({...form, title: e.target.value})} className={inputClass} placeholder="Hackathon title" />
          </div>

          <div>
            <label htmlFor="description" className="block text-sm font-medium text-gray-300 mb-1.5">Description</label>
            <textarea id="description" required rows={4} value={form.description} onChange={e => setForm({...form, description: e.target.value})} className={`${inputClass} resize-y`} placeholder="Describe the hackathon..." />
          </div>

          <div>
            <label htmlFor="rules" className="block text-sm font-medium text-gray-300 mb-1.5">Rules</label>
            <textarea id="rules" required rows={5} value={form.rules} onChange={e => setForm({...form, rules: e.target.value})} className={`${inputClass} resize-y`} placeholder="Include eligibility, allowed tools and AI use, scoring criteria, IP terms and organizer contact." />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="startAt" className="block text-sm font-medium text-gray-300 mb-1.5">Start Date & Time (IST, UTC+05:30)</label>
              <input id="startAt" type="datetime-local" required value={form.startAt} onChange={e => setForm({...form, startAt: e.target.value})} className={inputClass} />
            </div>
            <div>
              <label htmlFor="endAt" className="block text-sm font-medium text-gray-300 mb-1.5">End Date & Time (IST, UTC+05:30)</label>
              <input id="endAt" type="datetime-local" required value={form.endAt} onChange={e => setForm({...form, endAt: e.target.value})} className={inputClass} />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="status" className="block text-sm font-medium text-gray-300 mb-1.5">Status</label>
              <select id="status" value={form.status} onChange={e => setForm({...form, status: e.target.value})} className={inputClass}>
                <option value="LIVE">Automatic · follows dates</option>
                <option value="ENDED">Close immediately</option>
              </select>
            </div>
            <label className="text-sm text-gray-300">Test prize pool (INR)
              <input type="number" min={Number(form.registrationFeeRupees) > 0 ? 1 : 0} max={1000000} step="0.01" required
                value={form.prizePoolRupees} onChange={e => setForm({...form, prizePoolRupees: e.target.value})} className={inputClass} />
            </label>
            <div>
              <label htmlFor="maxRealParticipants" className="block text-sm font-medium text-gray-300 mb-1.5">Seat limit</label>
              <input id="maxRealParticipants" type="number" min={1} max={100} disabled={initialData?.isPilot} required value={form.maxRealParticipants} onChange={e => setForm({...form, maxRealParticipants: Number(e.target.value)})} className={inputClass} />
            </div>
          </div>

          <div>
            <label htmlFor="registrationFeeRupees" className="block text-sm font-medium text-gray-300 mb-1.5">Registration Fee (INR, 0 for free)</label>
            <input id="registrationFeeRupees" type="number" min={0} max={1000000} step="0.01" required value={form.registrationFeeRupees} onChange={e => setForm({...form, registrationFeeRupees: e.target.value})} className={inputClass} />
          </div>

          {(!isEdit || initialData?.isPilot) && <p className="text-sm text-amber-300">
            The first hackathon is limited to five participants. Only admins see attendance and full standings.
          </p>}
          <p className="text-sm text-gray-400">Test mode only. Set a fixed pool for the top 80% before registration.
            Fees, pool, dates and rules lock on the first order or registration.</p>
          <button type="submit" disabled={loading} className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-semibold py-2.5 rounded-lg transition-colors">
            {loading ? "Saving..." : isEdit ? "Update Hackathon" : "Create Hackathon"}
          </button>
        </form>
      </div>
    </main>
  );
}
