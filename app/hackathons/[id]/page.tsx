import { loadPlatform } from "@/lib/platformStore";
import { prizeFor, rupees } from "@/lib/platform";
import { eventStatus } from "@/lib/hackathonTiming";
import { getSession } from "@/lib/auth";
import { dbCount, dbOne, dbSelect } from "@/lib/supabase-db";
import type { AnnouncementRow, HackathonRow, RegistrationRow } from "@/lib/db-types";
import Navbar from "@/components/Navbar";
import Link from "next/link";
import { notFound } from "next/navigation";
import RegisterButton from "./RegisterButton";
import { checkoutMode } from "@/lib/razorpay";

type Props = { params: Promise<{ id: string }> };

export default async function HackathonDetailPage({ params }: Props) {
  const { id } = await params;
  const [session, { site }] = await Promise.all([getSession(), loadPlatform()]);
  const prize = prizeFor(site, id);
  const pool = prize.amounts.reduce((a,b) => a+b,0);

  const [hackathonBase, announcementRows, registrationCount] = await Promise.all([
    dbOne<HackathonRow>("hackathons", { id }),
    dbSelect<AnnouncementRow>("announcements", { select: "*", hackathonId: `eq.${id}`, order: "createdAt.desc" }),
    dbCount("registrations", { hackathonId: id }),
  ]);
  const hackathon = hackathonBase ? { ...hackathonBase, status: eventStatus(hackathonBase), announcements: announcementRows, _count: { registrations: registrationCount } } : null;

  if (!hackathon) notFound();

  // Check if user is registered
  let registration = null;
  if (session) {
    registration = await dbOne<RegistrationRow>("registrations", { userId: session.sub, hackathonId: id }, "*,submission:submissions(*)");
  }

  const isFull = hackathon._count.registrations >= hackathon.maxRealParticipants;
  const user = session ? { name: session.name, email: session.email, role: session.role } : null;

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar user={user} />

      <main className="flex-1 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 w-full">
        {/* Header */}
        <div className="mb-2">
          <Link href="/hackathons" className="text-gray-500 hover:text-gray-300 text-sm">← Back to Hackathons</Link>
        </div>

        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-8 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <h1 className="text-2xl sm:text-3xl font-bold text-white">{hackathon.title}</h1>
                <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                  hackathon.status === "LIVE"
                    ? "bg-green-500/20 text-green-400"
                    : hackathon.status === "UPCOMING"
                    ? "bg-blue-500/20 text-blue-400"
                    : "bg-gray-700 text-gray-400"
                }`}>
                  {hackathon.status}
                </span>
              </div>
              <p className="text-gray-400 text-sm">
                {new Date(hackathon.startAt).toLocaleDateString("en-IN", { dateStyle: "long" })} –{" "}
                {new Date(hackathon.endAt).toLocaleDateString("en-IN", { dateStyle: "long" })}
              </p>
              <p className="text-gray-400 text-sm mt-1">
                Registration: {hackathon.registrationFeePaise > 0 ? `₹${(hackathon.registrationFeePaise / 100).toFixed(2)}` : "Free"}
              </p>
              {(pool > 0 || prize.reward) && <section className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4">
                <h2 className="text-lg text-amber-300">{pool ? rupees(pool) + " prize pool" : "Winner reward"}</h2>
                <div className="mt-2 flex flex-wrap gap-4 text-sm">{prize.amounts.map((amount,i) => amount > 0 &&
                  <span key={i}>#{i+1} · {rupees(amount)}</span>)}</div>
                {prize.reward && <p className="mt-2 text-sm">Winner · {prize.reward}</p>}
              </section>}
            </div>

            <div className="flex flex-col items-end gap-2">
              <span className="text-gray-400 text-sm">
                {hackathon._count.registrations} / {hackathon.maxRealParticipants} participants
              </span>

              {registration ? (
                <div className="flex items-center gap-2">
                  <span className="bg-green-500/10 text-green-400 border border-green-500/20 text-sm px-3 py-1.5 rounded-lg">
                    Registered ✓
                  </span>
                  {hackathon.status === "LIVE" && (
                    <Link
                      href={`/hackathons/${id}/submit`}
                      className="bg-amber-500 hover:bg-amber-400 text-stone-950 text-sm px-4 py-1.5 rounded-lg font-medium transition-colors"
                    >
                      {registration.submission ? "Re-submit" : "Submit Project"}
                    </Link>
                  )}
                  {hackathon.resultsPublished && (
                    <Link
                      href={`/hackathons/${id}/leaderboard`}
                      className="bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-400 border border-yellow-500/20 text-sm px-4 py-1.5 rounded-lg transition-colors"
                    >
                      Leaderboard
                    </Link>
                  )}
                </div>
              ) : hackathon.status === "ENDED" ? (
                <span className="text-sm text-gray-400">Registrations closed</span>
              ) : isFull ? (
                <span className="bg-red-500/10 text-red-400 border border-red-500/20 text-sm px-4 py-1.5 rounded-lg">
                  Registrations Full
                </span>
              ) : session ? (
                <RegisterButton hackathonId={id} status={hackathon.status} registrationFeePaise={hackathon.registrationFeePaise} paymentMode={checkoutMode()} />
              ) : (
                <Link
                  href={`/login?redirect=/hackathons/${id}`}
                  className="bg-amber-500 hover:bg-amber-400 text-stone-950 text-sm px-4 py-1.5 rounded-lg font-medium transition-colors"
                >
                  Login to Register
                </Link>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <h2 className="text-gray-300 font-semibold mb-2">About</h2>
              <p className="text-gray-400 whitespace-pre-wrap">{hackathon.description}</p>
            </div>
            <div>
              <h2 className="text-gray-300 font-semibold mb-2">Rules</h2>
              <p className="text-gray-400 whitespace-pre-wrap">{hackathon.rules}</p>
            </div>
          </div>
        </div>

        {/* Announcements */}
        {hackathon.announcements.length > 0 && (
          <div>
            <h2 className="text-white font-semibold text-lg mb-4">Announcements</h2>
            <div className="space-y-3">
              {hackathon.announcements.map((ann) => (
                <div key={ann.id} className="bg-gray-900 border border-gray-800 rounded-xl p-5">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="text-white font-medium">{ann.title}</h3>
                    <span className="text-gray-500 text-xs">
                      {new Date(ann.createdAt).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                  <p className="text-gray-400 text-sm whitespace-pre-wrap">{ann.body}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {hackathon.resultsPublished && (
          <div className="mt-6 text-center">
            <Link
              href={`/hackathons/${id}/leaderboard`}
              className="inline-block bg-gradient-to-r from-yellow-600 to-amber-600 hover:from-yellow-500 hover:to-amber-500 text-white font-semibold px-8 py-3 rounded-xl transition-colors"
            >
              View Leaderboard
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
