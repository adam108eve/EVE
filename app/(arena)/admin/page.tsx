import TestOrders from "@/components/TestOrders";
import FilterRows from "@/components/FilterRows";
import { ist } from "@/lib/eventDisplay";
import { readAlerts } from "@/lib/alerts";
import { Suspense } from "react";
import { siteId } from "@/lib/platformStore";
import { eventStatus } from "@/lib/hackathonTiming";
import { getSession } from "@/lib/auth";
import { dbCount, dbSelect } from "@/lib/supabase-db";
import type { AnnouncementRow, HackathonRow } from "@/lib/db-types";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function AdminDashboard() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") redirect("/login");

  return (
    <div className="flex flex-col">

      <main id="main" tabIndex={-1} className="flex-1 max-w-[1440px] mx-auto px-5 sm:px-8 py-7 sm:py-9 w-full">
        <div className="operations flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[28px]">Event operations</h1>
            <p className="text-gray-400 text-sm mt-1">Manage events, review submissions and publish final results.</p>
          </div>
          <Link href="/admin/settings" className="rounded-lg border border-gray-700 px-4 py-2 text-sm text-gray-200 hover:bg-gray-800">
            Platform settings
          </Link>
        </div>
        <Suspense fallback={null}><Alerts /></Suspense>
        <Suspense fallback={<p role="status" className="py-6 text-gray-400">Loading event statistics…</p>}>
          <AdminOverview />
        </Suspense>
        <div className="mt-6"><Suspense fallback={<p role="status">Loading test payments…</p>}><TestOrders admin/></Suspense></div>
      </main>
    </div>
  );
}

async function AdminOverview() {
  const [hackathons, announcements, userCount] = await Promise.all([
    dbSelect<HackathonRow & { registrations: Array<{ count: number }> }>("hackathons", { select: "id,title,status,startAt,endAt,maxRealParticipants,resultsPublished,registrations(count)", order: "createdAt.desc" }).then((rows) => rows.map(({ registrations, ...row }) => ({
      ...row, status: eventStatus(row), _count: { registrations: registrations?.[0]?.count ?? 0 },
    }))),
    dbSelect<AnnouncementRow>("announcements", { select: "id,title,createdAt", id: "neq." + siteId, order: "createdAt.desc", limit: "5" }),
    dbCount("users", { role: "USER" }),
  ]);

  return (
    <>
        <dl className="mb-5 grid grid-cols-2 divide-x divide-gray-800 overflow-hidden rounded-2xl border border-gray-800 bg-gray-900 sm:grid-cols-4">
          {[
            ["Hackathons", hackathons.length],
            ["Live now", hackathons.filter(h => h.status === "LIVE").length],
            ["Participants", userCount],
            ["Registrations", hackathons.reduce((total, h) => total + h._count.registrations, 0)],
          ].map(([label, value]) => (
            <div key={label} className="px-5 py-4 sm:px-6">
              <dt className="text-xs text-gray-400">{label}</dt>
              <dd className={"mt-1 text-xl font-semibold tabular-nums " + (label === "Live now" ? "text-amber-400" : "text-white")}>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* Hackathons Table */}
        <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-white text-sm font-semibold">Hackathons</h2>
            <Link href="/admin/hackathons/new" className="text-amber-400 hover:text-amber-300 text-sm lg:hidden">+ New hackathon</Link>
          </div>

          {hackathons.length === 0 ? (
            <div className="px-6 py-12 text-center text-gray-400">No hackathons yet.</div>
          ) : (
            <FilterRows label="Search events" rows={hackathons.map(h=>({text:h.title,state:h.resultsPublished?"Published":h.status}))}>
              {hackathons.map((h) => (
                <div key={h.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-white font-medium wrap-anywhere">{h.title}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        h.status === "LIVE" ? "bg-green-500/20 text-green-400" :
                        h.status === "UPCOMING" ? "bg-blue-500/20 text-blue-400" :
                        "bg-gray-700 text-gray-400"
                      }`}>{h.status}</span>
                      {h.resultsPublished && (
                        <span className="text-xs bg-yellow-500/20 text-yellow-400 px-2 py-0.5 rounded-full">Published</span>
                      )}
                    </div>
                    <p className="text-gray-400 text-xs mt-0.5">
                      {h._count.registrations}/{h.maxRealParticipants} participants · {ist(h.startAt)} – {ist(h.endAt)}
                    </p>
                    <progress aria-label={h.title + " registration capacity"} value={h._count.registrations}
                      max={h.maxRealParticipants} className="mt-2 block h-1 w-40 max-w-full overflow-hidden rounded-full accent-amber-400" />
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Link href={`/admin/hackathons/${h.id}`} className="bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs px-3 py-1.5 rounded-lg transition-colors">Manage</Link>
                    {!h.resultsPublished&&<Link href={`/admin/hackathons/${h.id}/edit`} className="bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs px-3 py-1.5 rounded-lg transition-colors">Edit</Link>}
                  </div>
                </div>
              ))}
            </FilterRows>
          )}
        </div>

        {/* Announcements */}
        <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-white text-sm font-semibold">Announcements</h2>
            <Link href="/admin/announcements/new" className="text-amber-400 hover:text-amber-300 text-sm">+ Post</Link>
          </div>
          {announcements.length === 0 ? (
            <div className="px-6 py-8 text-center text-gray-400">No announcements yet.</div>
          ) : (
            <div className="divide-y divide-gray-800">
              {announcements.map((ann) => (
                <div key={ann.id} className="px-6 py-4">
                  <p className="text-white font-medium text-sm">{ann.title}</p>
                  <p className="text-gray-400 text-xs mt-0.5">{new Date(ann.createdAt).toLocaleDateString()}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        </div>
    </>
  );
}

async function Alerts() {
  const messages = await readAlerts().catch(() => ["Monitoring unavailable"]);
  if (!messages.length) return null;
  return <aside role="status" className="mb-5 rounded-xl bg-amber-500/10 p-4 text-amber-300">
    <strong>Alerts in the last 24 hours</strong>
    <ul>{messages.map(item => <li key={item}>{item}</li>)}</ul>
  </aside>;
}
