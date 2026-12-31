import { getSession } from "@/lib/auth";
import { dbOne } from "@/lib/supabase-db";
import { rupees } from "@/lib/platform";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";

export default async function PrivateResult({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) notFound();
  if (session.role === "ADMIN") redirect("/admin/hackathons/" + id);

  const registration = await dbOne<{ id: string; event: {title: string; resultsPublished: boolean} }>(
    "registrations", { userId: session.sub, hackathonId: id }, "id,event:hackathons(title,resultsPublished)");
  if (!registration?.event) notFound();
  const result = registration.event.resultsPublished
    ? await dbOne<{ score: number; prizePaise: number | null }>("leaderboard_entries",
        { hackathonId: id, registrationId: registration.id, isPlaceholder: false }, "score,prizePaise")
    : null;

  return <main id="main" tabIndex={-1} className="mx-auto w-full max-w-xl px-5 py-12">
    <Link className="text-sm text-amber-300" href={"/hackathons/" + id}>← Back to event</Link>
    <h1 className="mt-5 text-3xl font-semibold">{registration.event.title}</h1>
    <section className="mt-6 space-y-4 rounded-2xl border border-gray-800 bg-gray-900 p-6">
      <h2 className="text-lg font-semibold">Your private result</h2>
      {result?.prizePaise != null ? <>
        <p className="text-3xl font-semibold">{result.score} / 100</p>
        <p className="text-amber-300">{result.prizePaise > 0 ? "Test prize " + rupees(result.prizePaise / 100) : "No prize awarded"}</p>
        <p className="text-sm text-gray-400">Test prizes have no cash value.</p>
      </> : <p>{registration.event.resultsPublished ? "No verified result available." : "Results have not been published yet."}</p>}
      <Link href="/dashboard/results" className="text-link">All results and certificates</Link>
    </section>
  </main>;
}
