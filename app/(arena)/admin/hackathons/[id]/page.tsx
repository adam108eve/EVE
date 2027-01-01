import FilterRows from "@/components/FilterRows";
import { ist } from "@/lib/eventDisplay";
import { rankedParticipants } from "@/lib/awards";
import { loadPlatform } from "@/lib/platformStore";
import { awardFor, rupees } from "@/lib/platform";
import { eventStatus } from "@/lib/hackathonTiming";
import { getSession } from "@/lib/auth";
import { dbSelect } from "@/lib/supabase-db";
import type { HackathonRow, RegistrationRow, SubmissionRow } from "@/lib/db-types";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import AdminHackathonActions from "./AdminHackathonActions";

type Props = { params: Promise<{ id: string }> };

export default async function AdminHackathonPage({ params }: Props) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") redirect("/login");

  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) notFound();
  const [row] = await dbSelect<Omit<HackathonRow, "registrations"> & { registrations: Array<RegistrationRow & { user: NonNullable<RegistrationRow["user"]>; submission: SubmissionRow | null }> }>("hackathons", {
    select: "*,registrations:registrations(*,user:users(id,name,email,college),submission:submissions(*))",
    id: `eq.${id}`, "registrations.order": "createdAt.asc", limit: "1",
  });
  const hackathon = row ? { ...row, _count: { registrations: row.registrations.length } } : null;

  if (!hackathon) notFound();
  const [{ site }, entries] = await Promise.all([loadPlatform(), hackathon.resultsPublished ? rankedParticipants(id) : []]);


  const submissions = hackathon.registrations.flatMap(r => r.submission ? [r.submission] : []);
  const reviewed = submissions.filter(s => s.score !== null).length;
  return (
    <div className="flex flex-col">

      <main id="main" tabIndex={-1} className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 w-full">
        <div className="mb-6">
          <Link href="/admin" className="text-gray-500 hover:text-gray-300 text-sm">← Admin Panel</Link>
          <div className="flex items-start justify-between mt-2 flex-wrap gap-4">
            <div>
              <h1 className="text-2xl font-bold text-white">{hackathon.title}</h1>
              <p className="text-gray-400 text-sm mt-1">
                {hackathon._count.registrations}/{hackathon.maxRealParticipants} participants ·{" "}
                {eventStatus(hackathon)} ·{" "}
                {hackathon.resultsPublished ? "Results Published" : "Results Hidden"}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {!hackathon.resultsPublished && <>
                <Link href={`/admin/hackathons/${id}/edit`} className="rounded-lg bg-gray-800 px-4 py-2 text-sm">Edit event</Link>
                <AdminHackathonActions hackathonId={id} ready={eventStatus(hackathon) === "ENDED" &&
                  submissions.length > 0 && reviewed === submissions.length} />
              </>}
            </div>
          </div>
        </div>

        <section className="mb-6 space-y-2 rounded-xl border border-gray-800 p-5 text-sm">
          <h2 className="text-lg font-semibold">Human judging · {reviewed}/{submissions.length} reviewed</h2>
          {!!submissions.length&&<progress className="w-full" aria-label="Reviews complete" value={reviewed} max={submissions.length}/>}
          <p>Closes {ist(hackathon.endAt)}</p>
          <p>Test pool {rupees(hackathon.prizePoolPaise / 100)} · No transfers</p>
          <p>After closing, grade every submission. Only entrants who submitted can rank.
            The top 80% share the pool equally, rounded down to at least one winner, including cutoff ties.</p>
          {hackathon.resultsPublished && !entries.length && <p>Historical results require review.</p>}
        </section>
        <div className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-800">
            <h2 className="text-white font-semibold">Participants &amp; submissions</h2>
            <p className="muted text-sm mt-2">Treat ZIP files as untrusted. Use a witnessed demo for review. Do not open or execute archives on a reviewer workstation.</p>
          </div>

          {hackathon.registrations.length === 0 ? (
            <div className="px-6 py-12 text-center text-gray-500">No participants yet.</div>
          ) : (
            <FilterRows label="Search people and projects" rows={hackathon.registrations.map(r=>({
              text:[r.user.name,r.user.email,r.submission?.title].join(" "),
              state:!r.submission?"No submission":r.submission.score===null?"Needs review":"Reviewed",
            }))}>
              {hackathon.registrations.map((reg) => {
                const award = awardFor(site, hackathon, reg.id, entries);
                return (
                <div key={reg.id} className="px-6 py-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div>
                      <p className="text-white font-medium">{reg.user.name}</p>
                      <p className="text-gray-500 text-sm">{reg.user.email} · {reg.user.college ?? "No college"}</p>
                      {award && <p className="mt-1 text-sm text-amber-400">
                        Rank #{award.rank}
                        {award.earned && " · " + site.badge}
                        {award.amount ? " · Test prize " + rupees(award.amount) : ""}
                        {award.reward && " · " + award.reward}
                      </p>}
                    </div>

                    {reg.submission ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <a
                          href={`/api/admin/hackathons/${id}/submissions/${reg.submission.id}/download`}
                          className="bg-green-600 hover:bg-green-500 text-white text-xs px-3 py-1.5 rounded-lg transition-colors"
                        >
                          Download ZIP
                        </a>
                        {!hackathon.resultsPublished && <Link
                          href={`/admin/hackathons/${id}/submissions/${reg.submission.id}/evaluate`}
                          className="bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs px-3 py-1.5 rounded-lg transition-colors"
                        >
                          Evaluate
                        </Link>}
                      </div>
                    ) : (
                      <span className="text-gray-500 text-sm">No submission</span>
                    )}
                  </div>

                  {reg.submission && (
                    <div className="mt-3 bg-gray-800/50 rounded-lg p-4 text-sm">
                      <p className="text-white font-medium">{reg.submission.title}</p>
                      <p className="text-gray-400 mt-1">{reg.submission.description}</p>
                      {reg.submission.repoUrl && (
                        <a href={reg.submission.repoUrl} target="_blank" rel="noopener noreferrer" className="text-amber-400 hover:underline text-xs mt-1 inline-block">
                          {reg.submission.repoUrl}
                        </a>
                      )}
                      <div className="flex flex-wrap items-center gap-4 mt-2 text-gray-500 text-xs">
                        <span>Size: {(reg.submission.zipSize / 1024 / 1024).toFixed(2)} MB</span>
                        <span>Submitted: {ist(reg.submission.submittedAt)}</span>
                        {reg.submission.score !== null && (
                          <span className="text-amber-400 font-semibold">Score: {reg.submission.score}/100</span>
                        )}
                      </div>
                      {reg.submission.adminFeedback && (
                        <p className="text-gray-400 mt-2 text-xs italic">Feedback: {reg.submission.adminFeedback}</p>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
            </FilterRows>
          )}
        </div>
      </main>
    </div>
  );
}
